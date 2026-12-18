import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from exporters.quality import _coverage_rows


class CoverageTests(unittest.TestCase):
    def test_canonical_language_and_missing_coverage_are_preserved(self):
        with tempfile.TemporaryDirectory() as temp:
            report_dir = Path(temp)
            report = report_dir / "javascript" / "example.json"
            report.parent.mkdir()
            report.write_text(json.dumps({
                "language": "typescript",
                "project": "example",
                "tasks": {
                    "L3_a": {"coverage_pct": 0, "lines_covered": 0, "lines_total": 4},
                    "L3_b": {"coverage_pct": None, "unavailable_reason": "no_matching_lines"},
                },
            }))
            task_ids = {f"javascript/example/L3_{suffix}" for suffix in ("a", "b", "c")}
            with patch("exporters.quality.source_link", side_effect=lambda path: path.name):
                measured, unavailable, absent = _coverage_rows(
                    "L3", task_ids, report_dir, branch=False,
                )

        self.assertEqual(measured["language"], "javascript")
        self.assertEqual(measured["coverage"], 0)
        self.assertIsNone(measured["unavailableReason"])
        self.assertIsNone(unavailable["coverage"])
        self.assertEqual(unavailable["unavailableReason"], "no_matching_lines")
        self.assertIsNone(absent["sourceLink"])
        self.assertEqual(absent["unavailableReason"], "not_measured_in_report")

    def test_go_branch_coverage_is_unavailable(self):
        with tempfile.TemporaryDirectory() as temp:
            [row] = _coverage_rows("L0", {"go/example/L0_example"}, Path(temp), branch=True)
        self.assertIsNone(row["coverage"])
        self.assertEqual(row["unavailableReason"], "go_branch_coverage_not_supported")


if __name__ == "__main__":
    unittest.main()
