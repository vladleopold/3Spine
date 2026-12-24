import importlib.util
import unittest
from pathlib import Path

SPEC = importlib.util.spec_from_file_location("psd2json_converter", Path("ci/psd2json-to-spine.py"))
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


class SourceLayerInventoryTests(unittest.TestCase):
    def test_empty_leaf_is_retained_as_excluded(self):
        result = MODULE.build_source_layer_inventory([{"name": "Blank", "empty": True}])
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]["sourceName"], "Blank")
        self.assertFalse(result[0]["exported"])
        self.assertEqual(result[0]["excludedReason"], "empty-layer")

    def test_duplicate_names_receive_distinct_source_ids_and_indices(self):
        result = MODULE.build_source_layer_inventory([
            {"name": "shine", "empty": False}, {"name": "shine", "empty": False}
        ])
        self.assertEqual([item["sourceName"] for item in result], ["shine", "shine"])
        self.assertEqual([item["sourceIndex"] for item in result], [0, 1])
        self.assertEqual([item["id"] for item in result], ["source-layer-0", "source-layer-1"])

    def test_nested_group_path_is_preserved(self):
        result = MODULE.build_source_layer_inventory([
            {"name": "FX", "set": True, "layers": [{"name": "Spark", "empty": False}]}
        ])
        self.assertEqual(result[0]["groupPath"], ["FX"])

    def test_indices_remain_unique_across_sibling_groups(self):
        result = MODULE.build_source_layer_inventory([
            {"name": "A", "set": True, "layers": [{"name": "Same", "empty": False}]},
            {"name": "B", "set": True, "layers": [{"name": "Same", "empty": True}]},
            {"name": "Tail", "empty": False},
        ])
        self.assertEqual([item["sourceIndex"] for item in result], [0, 1, 2])
        self.assertEqual(len({item["id"] for item in result}), 3)

    def test_inventory_is_embedded_in_generated_spine_zip(self):
        import io
        import json
        import zipfile
        source = io.BytesIO()
        with zipfile.ZipFile(source, "w") as archive:
            archive.writestr("skeleton.json", "{}")
            archive.writestr("skeleton.atlas", "")
        inventory = MODULE.build_source_layer_inventory([
            {"name": "Blank", "empty": True},
            {"name": "shine", "empty": False},
        ])
        enriched = MODULE.embed_source_layer_inventory(source.getvalue(), inventory, "fixture.psd")
        with zipfile.ZipFile(io.BytesIO(enriched)) as archive:
            payload = json.loads(archive.read("source-layer-inventory.json"))
        self.assertEqual(payload["sourceFileName"], "fixture.psd")
        self.assertEqual(len(payload["layers"]), 2)
        self.assertEqual(payload["layers"][0]["excludedReason"], "empty-layer")

    def test_planner_missing_clips_reports_response_shape(self):
        plan = {
            "scene": {"nodes": [{"id": "a"}]},
            "validation": {"initialPosePreserved": True, "drawOrderPreserved": True, "sourceLayers": 1},
        }
        with self.assertRaisesRegex(ValueError, "scene keys=.*nodes"):
            MODULE.validate_planner_scene(plan, 1)

    def test_planner_requires_animation_clips_without_silent_fallback(self):
        plan = {
            "scene": {"nodes": [{"id": "a"}], "clips": []},
            "validation": {"initialPosePreserved": True, "drawOrderPreserved": True, "sourceLayers": 1},
        }
        with self.assertRaisesRegex(ValueError, "clips=0"):
            MODULE.validate_planner_scene(plan, 1)

    def test_studio_planner_canary_embeds_source_inventory_before_runtime_check(self):
        workflow = Path(".github/workflows/diagnose-studio-plan.yml").read_text()
        self.assertIn("source-layer-inventory.json", workflow)
        self.assertIn("sourceIndex", workflow)
        self.assertIn("exportId", workflow)
        self.assertIn("Do not create animation tracks with property opacity", workflow)
        self.assertIn("opacity values must remain in the 0..1 range", workflow)


if __name__ == "__main__":
    unittest.main()
