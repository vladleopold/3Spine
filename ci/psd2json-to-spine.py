#!/usr/bin/env python3
"""Convert a public PSD2JSON ZIP through Studio Planner/Generator and verify the package with Spine Runtime."""
from __future__ import annotations

import argparse
import base64
import io
import json
import os
import stat
import sys
import time
import urllib.request
import zipfile
from pathlib import PurePosixPath
from urllib.parse import unquote, urlparse

from PIL import Image

PLAN_URL = "https://spine-plan-api.spine-animator-f8692224.workers.dev/api/plan-async"
PLAN_STATUS_URL = "https://spine-plan-api.spine-animator-f8692224.workers.dev/api/plan-status"
BUILD_URL = "https://spine-generator.spine-animator-f8692224.workers.dev/api/build"
MAX_ARCHIVE = 200 * 1024 * 1024
MAX_PIXELS = 25_000_000
HEADERS = {
    "Origin": "https://spineanimator.github.io",
    "Content-Type": "application/json",
    "User-Agent": "3Spine-PSD2JSON-Runtime-Acceptance/1.0",
}


def safe_member(name: str) -> bool:
    path = PurePosixPath(name)
    return bool(name and not path.is_absolute() and "\\" not in name
                and all(part not in ("", ".", "..") for part in name.split("/")))


def read_archive(path: str) -> tuple[dict, dict[str, bytes]]:
    raw = open(path, "rb").read()
    if len(raw) > MAX_ARCHIVE:
        raise ValueError("PSD2JSON archive exceeds 200 MB")
    for _ in range(3):
        with zipfile.ZipFile(io.BytesIO(raw)) as archive:
            files = {}
            nested = []
            total = 0
            for info in archive.infolist():
                if info.is_dir():
                    continue
                if not safe_member(info.filename):
                    raise ValueError("Unsafe archive path: " + info.filename)
                if stat.S_ISLNK((info.external_attr >> 16) & 0xFFFF):
                    raise ValueError("Archive symlinks are not accepted")
                total += info.file_size
                if total > MAX_ARCHIVE:
                    raise ValueError("Expanded PSD2JSON archive exceeds 200 MB")
                data = archive.read(info)
                if info.filename.lower().endswith(".zip"):
                    nested.append(data)
                else:
                    files[info.filename] = data
        psd2json_names = [n for n in files if PurePosixPath(n).name.lower() == "psd2json.json"]
        if psd2json_names:
            if len(psd2json_names) != 1:
                raise ValueError("Archive must contain exactly one psd2json.json document")
            metadata = json.loads(files[psd2json_names[0]].decode("utf-8-sig"))
            if not isinstance(metadata, dict) or not isinstance(metadata.get("size"), list):
                raise ValueError("Input JSON is not a PSD2JSON document")
            return metadata, files
        if len(nested) != 1:
            raise ValueError("Could not identify one nested PSD2JSON archive")
        raw = nested[0]
    raise ValueError("Nested ZIP depth exceeds safety limit")


def post_with_retry(url: str, payload: dict, timeout: int) -> tuple[bytes, str]:
    data = json.dumps(payload, separators=(",", ":")).encode()
    retryable = {429, 500, 502, 503, 504}
    last_error = None
    for attempt in range(4):
        request = urllib.request.Request(url, data=data, headers=HEADERS, method="POST")
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                return response.read(), response.headers.get("Content-Type", "").lower()
        except urllib.error.HTTPError as error:
            last_error = error
            if error.code not in retryable or attempt == 3:
                raise
            retry_after = error.headers.get("Retry-After", "")
            try:
                delay = min(20, max(1, int(retry_after)))
            except ValueError:
                delay = 2 ** (attempt + 1)
            print(f"Service HTTP {error.code}; retry {attempt + 1}/3 in {delay}s", file=sys.stderr)
        except (urllib.error.URLError, TimeoutError) as error:
            last_error = error
            if attempt == 3:
                raise
            delay = 2 ** (attempt + 1)
            print(f"Service network error; retry {attempt + 1}/3 in {delay}s: {error}", file=sys.stderr)
        time.sleep(delay)
    raise RuntimeError("Service request exhausted retries") from last_error


def decode_json(raw: bytes, content_type: str, service: str) -> dict:
    try:
        result = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise ValueError(service + " returned invalid JSON (content-type: " + content_type + ")") from error
    if not isinstance(result, dict):
        raise ValueError(service + " returned a non-object JSON response")
    return result


def request_plan(payload: dict) -> dict:
    raw, content_type = post_with_retry(PLAN_URL, payload, timeout=45)
    queued = decode_json(raw, content_type, "Planner")
    job_id = queued.get("jobId")
    if not isinstance(job_id, str) or len(job_id) != 36:
        raise ValueError("Async Planner did not return a valid jobId")
    deadline = time.monotonic() + 590
    retryable = {429, 500, 502, 503, 504}
    while time.monotonic() < deadline:
        request = urllib.request.Request(
            PLAN_STATUS_URL + "?id=" + job_id,
            headers={"Origin": HEADERS["Origin"], "User-Agent": HEADERS["User-Agent"]},
            method="GET",
        )
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                state = decode_json(response.read(), response.headers.get("Content-Type", "").lower(), "Planner status")
        except urllib.error.HTTPError as error:
            if error.code not in retryable:
                raise
            print(f"Planner status HTTP {error.code}; retrying in 5s", file=sys.stderr)
            time.sleep(5)
            continue
        except (urllib.error.URLError, TimeoutError) as error:
            print(f"Planner status network error; retrying in 5s: {error}", file=sys.stderr)
            time.sleep(5)
            continue
        status = state.get("status")
        if status == "complete":
            plan = state.get("plan")
            if not isinstance(plan, dict):
                raise ValueError("Async Planner completed without a plan object")
            return plan
        if status == "failed":
            detail = (state.get("error") or {}).get("message") or "unknown workflow error"
            raise ValueError("Async Planner failed: " + str(detail))
        if status not in ("queued", "running"):
            raise ValueError("Async Planner returned an unknown job status: " + str(status))
        time.sleep(5)
    raise TimeoutError("Async Planner did not complete within 590 seconds")


def request_zip(payload: dict) -> bytes:
    result, content_type = post_with_retry(BUILD_URL, payload, timeout=60)
    if len(result) < 100 or not result.startswith(b"PK\x03\x04"):
        raise ValueError("Generator did not return a ZIP archive (content-type: " + content_type + ")")
    return result


def extract_spine_zip(data: bytes, destination: str) -> None:
    os.makedirs(destination, exist_ok=True)
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        names = archive.namelist()
        if "skeleton.json" not in names or "skeleton.atlas" not in names:
            raise ValueError("Generator ZIP must contain skeleton.json and skeleton.atlas at its root")
        for info in archive.infolist():
            if not safe_member(info.filename) or stat.S_ISLNK((info.external_attr >> 16) & 0xFFFF):
                raise ValueError("Generator ZIP contains an unsafe member: " + info.filename)
        archive.extractall(destination)


def png_data_uri(data: bytes) -> str:
    return "data:image/png;base64," + base64.b64encode(data).decode("ascii")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--extract-dir", required=True)
    args = parser.parse_args()

    metadata, files = read_archive(args.input)
    width, height = metadata["size"]
    if (not isinstance(width, int) or not isinstance(height, int)
            or width < 1 or height < 1 or width * height > MAX_PIXELS):
        raise ValueError("Invalid PSD2JSON canvas dimensions")
    if metadata.get("options", {}).get("flattenOpacity") is not True:
        raise ValueError("PSD2JSON export must use flattenOpacity=true")

    layers = []
    composite = Image.new("RGBA", (width, height), (0, 0, 0, 0))

    def visit(items: list, parents: list[str] | None = None) -> None:
        parents = parents or []
        if not isinstance(items, list):
            raise ValueError("PSD2JSON group layers must be an array")
        for layer in items:
            if not isinstance(layer, dict):
                raise ValueError("PSD2JSON contains invalid layer metadata")
            label = str(layer.get("name") or "unnamed")
            if layer.get("set") is True:
                mode = str(layer.get("blendMode", "")).lower()
                if mode not in ("normal", "pass through", "pass-through", "passthrough"):
                    raise ValueError("Unsupported group blend mode: " + mode)
                visit(layer.get("layers"), parents + [label])
                continue
            if layer.get("empty") is True:
                continue
            if layer.get("empty") is not False:
                raise ValueError("Layer empty-state metadata is missing: " + label)
            if str(layer.get("blendMode", "normal")).lower() != "normal":
                raise ValueError("Unsupported layer blend mode: " + label)
            bounds = layer.get("bounds")
            if not isinstance(bounds, list) or len(bounds) != 4:
                raise ValueError("Layer bounds are missing: " + label)
            x, y, right, bottom = [int(round(float(v))) for v in bounds]
            if x < 0 or y < 0 or right <= x or bottom <= y or right > width or bottom > height:
                raise ValueError("Layer bounds are outside the PSD canvas: " + label)
            name = unquote(str(layer.get("path") or ""))
            if not safe_member(name) or not name.lower().endswith(".png") or name not in files:
                raise ValueError("Missing or unsafe PNG asset for layer: " + label)
            data = files[name]
            with Image.open(io.BytesIO(data)) as source:
                image = source.convert("RGBA")
            if abs(image.width - (right - x)) > 1 or abs(image.height - (bottom - y)) > 1:
                raise ValueError("Layer PNG dimensions do not match bounds: " + label)
            if image.size != (right - x, bottom - y):
                image = image.resize((right - x, bottom - y))
            normalized = io.BytesIO()
            image.save(normalized, format="PNG")
            composite.alpha_composite(image, (x, y))
            layers.append({
                "id": "/".join(parents + [label]),
                "image": png_data_uri(normalized.getvalue()),
                "bounds": {"x": x, "y": y, "width": right - x, "height": bottom - y},
            })

    visit(metadata.get("layers"))
    if not layers:
        raise ValueError("PSD2JSON contains no non-empty raster layers")
    if "layers_manifest.json" in files:
        manifest = json.loads(files["layers_manifest.json"].decode("utf-8-sig"))
        manifest_canvas = manifest.get("canvas") or {}
        if (manifest_canvas.get("width") != width or manifest_canvas.get("height") != height
                or manifest.get("layerCount") != len(layers)):
            raise ValueError("layers_manifest.json does not match PSD2JSON canvas or non-empty layer count")

    image_buffer = io.BytesIO()
    composite.save(image_buffer, format="PNG")
    composite_uri = png_data_uri(image_buffer.getvalue())
    body = {
        "image": composite_uri,
        "layers": layers,
        "description": "Animate this layered PSD composition while preserving every source layer, its initial pose, positions and draw order.",
        "instructions": "Preserve all source layers, canvas dimensions, layer bounds and draw order. Do not flatten the scene. All animation track values for property opacity MUST be normalized decimal values from 0.0 through 1.0; never emit opacity key values as percentages or 0–255 values.",
    }
    plan = request_plan(body)
    scene = plan.get("scene") or {}
    validation = plan.get("validation") or {}
    if (len(scene.get("nodes") or []) < len(layers)
            or not (scene.get("clips") or [])
            or validation.get("initialPosePreserved") is not True
            or validation.get("drawOrderPreserved") is not True
            or validation.get("sourceLayers") != len(layers)):
        raise ValueError("Planner did not preserve source layers and initial scene state")
    spine_zip = request_zip({
        "canvas": {"width": width, "height": height},
        "layers": layers,
        "scene": scene,
    })
    with open(args.output, "wb") as output:
        output.write(spine_zip)
    extract_spine_zip(spine_zip, args.extract_dir)
    print(json.dumps({
        "status": "zip-built",
        "source": metadata.get("name") or "PSD2JSON archive",
        "canvas": {"width": width, "height": height},
        "sourceLayers": len(layers),
        "plannerNodes": len(scene.get("nodes") or []),
        "zipBytes": len(spine_zip),
        "extractDir": args.extract_dir,
    }))


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:
        print("PSD2JSON to Spine conversion failed:", error, file=sys.stderr)
        raise SystemExit(1)
