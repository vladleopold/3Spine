import importlib.util
import unittest
from pathlib import Path
from unittest.mock import patch

SPEC = importlib.util.spec_from_file_location("psd2json_converter", Path("ci/psd2json-to-spine.py"))
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


class PlannerGenerationRetryTests(unittest.TestCase):
    def test_missing_animation_clips_retries_the_async_planner_job(self):
        expected = {
            "scene": {"nodes": [{"id": "a"}], "clips": [{"name": "main-anim"}]},
            "validation": {"initialPosePreserved": True, "drawOrderPreserved": True, "sourceLayers": 1},
        }
        with patch.object(
            MODULE,
            "request_plan",
            side_effect=[
                ValueError("Async Planner failed: Scene model did not return animation clips"),
                expected,
            ],
        ) as request:
            result = MODULE.request_plan_with_generation_retry({"instructions": "return main-anim", "layers": [{}]})

        self.assertEqual(result, expected)
        self.assertEqual(request.call_count, 2)

    def test_completed_plan_without_clips_is_retried(self):
        expected = {
            "scene": {"nodes": [{"id": "a"}], "clips": [{"name": "main-anim"}]},
            "validation": {"initialPosePreserved": True, "drawOrderPreserved": True, "sourceLayers": 1},
        }
        missing = {
            "scene": {"nodes": [{"id": "a"}], "clips": []},
            "validation": {"initialPosePreserved": True, "drawOrderPreserved": True, "sourceLayers": 1},
        }
        with patch.object(MODULE, "request_plan", side_effect=[missing, expected]) as request:
            result = MODULE.request_plan_with_generation_retry({"instructions": "return main-anim", "layers": [{}]})
        self.assertEqual(result, expected)
        self.assertEqual(request.call_count, 2)

    def test_unrelated_planner_failures_are_not_retried(self):
        with patch.object(
            MODULE,
            "request_plan",
            side_effect=ValueError("Async Planner failed: invalid source image"),
        ) as request:
            with self.assertRaisesRegex(ValueError, "invalid source image"):
                MODULE.request_plan_with_generation_retry({"instructions": "return main-anim", "layers": [{}]})

        self.assertEqual(request.call_count, 1)

    def test_missing_animation_clips_fail_after_bounded_attempts(self):
        with patch.object(
            MODULE,
            "request_plan",
            side_effect=ValueError("Async Planner failed: Scene model did not return animation clips"),
        ) as request:
            with self.assertRaisesRegex(ValueError, "Planner generation retries exhausted"):
                MODULE.request_plan_with_generation_retry({"instructions": "return main-anim", "layers": [{}]}, max_attempts=3)

        self.assertEqual(request.call_count, 3)


if __name__ == "__main__":
    unittest.main()
