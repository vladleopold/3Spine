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


if __name__ == "__main__":
    unittest.main()
