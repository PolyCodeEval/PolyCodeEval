"""Export coverage and prompt-quality records."""

from __future__ import annotations

import json
import re
import statistics
from collections import defaultdict
from pathlib import Path
from typing import Any

from .common import EXPECTED_TASKS, FINAL, load_json, round_value, source_link


PROMPT_QUALITY = {
    "L0": ("l0_prompt_score", ("sonnet4.6_judge", "dpskv4pro_judge", "gpt5.4_judge")),
    "L2": ("l2_prompt_score", ("sonnet4.6_judge", "dpskv4_judge", "gpt5.4_judge")),
    "L3": ("l3_prompt_score", ("sonnet4.6_judge", "dpskv4pro_judge", "gpt5.4_judge")),
}
PROMPT_QUALITY_REEVALUATIONS = Path(__file__).resolve().parents[1] / "data/prompt-quality-reevaluations.json"
JUDGE_LABELS = {
    "sonnet4.6_judge": "Claude Sonnet 4.6",
    "dpskv4_judge": "DeepSeek-V4-Pro",
    "dpskv4pro_judge": "DeepSeek-V4-Pro",
    "gpt5.4_judge": "GPT-5.4",
}


def _coverage_rows(
    level: str, task_ids: set[str], report_dir: Path, *, branch: bool,
) -> list[dict[str, Any]]:
    if not report_dir.is_dir():
        raise FileNotFoundError(f"Missing {level} coverage reports: {report_dir}")
    details: dict[str, tuple[dict[str, Any], Path]] = {}
    for path in sorted(report_dir.glob("*/*.json")):
        report = load_json(path)
        language = path.parent.name
        declared = report["language"]
        if ("javascript" if declared == "typescript" else declared) != language:
            raise ValueError(f"Coverage language disagrees with dataset location: {path}")
        for task, detail in report["tasks"].items():
            task_id = f"{language}/{report['project']}/{task}"
            if task_id not in task_ids or task_id in details:
                raise ValueError(f"Unknown or duplicate {level} coverage task: {task_id}")
            details[task_id] = (detail, path)

    rows = []
    for task_id in sorted(task_ids):
        language, project, _ = task_id.split("/", 2)
        detail, path = details.get(task_id, ({}, None))
        rate = detail.get("branch_coverage_pct" if branch else "coverage_pct")
        counts = "branches" if branch else "lines"
        total = detail.get(f"{counts}_total")
        reason = detail.get("unavailable_reason") or "not_measured_in_report"
        if branch and language == "go":
            rate, reason = None, "go_branch_coverage_not_supported"
        elif branch and total == 0:
            rate, reason = None, "no_measurable_branches"
        if rate is not None and not 0 <= float(rate) <= 100:
            raise ValueError(f"Invalid coverage percentage for {task_id}: {rate}")
        rows.append({
            "level": level,
            "language": language,
            "project": project,
            "taskId": task_id,
            "coverage": round_value(float(rate) / 100.0) if rate is not None else None,
            f"{counts}Covered": detail.get(f"{counts}_covered"),
            f"{counts}Total": total,
            "sourceLink": source_link(path) if path else None,
            "coverageSource": detail.get("coverage_source"),
            "unavailableReason": reason if rate is None else None,
        })
    return rows


def build_coverage(task_sets: dict[str, set[str]]) -> dict[str, Any]:
    tasks, branch_tasks = [], []
    for level, task_ids in task_sets.items():
        line_root = FINAL / "coverage_report"
        if level in {"L2", "L3"}:
            line_root /= "task_scope_rerun"
        tasks.extend(_coverage_rows(level, task_ids, line_root / level, branch=False))
        branch_tasks.extend(_coverage_rows(
            level, task_ids, FINAL / "coverage_branch_report" / level, branch=True,
        ))

    by_project: dict[tuple[str, str], dict[str, list[float]]] = defaultdict(lambda: defaultdict(list))
    for row in tasks:
        if row["coverage"] is not None:
            by_project[row["language"], row["project"]][row["level"]].append(row["coverage"])
    projects = [{
        "language": language,
        "project": project,
        "projectLineCoverage": round_value(statistics.mean(levels["L0"])),
        "levels": {
            level: {
                "taskCount": len(values),
                "mean": round_value(statistics.mean(values)),
                "minimum": min(values),
                "maximum": max(values),
            }
            for level, values in levels.items()
        },
    } for (language, project), levels in sorted(by_project.items())]

    def available(rows: list[dict[str, Any]]) -> dict[str, int]:
        return {
            level: sum(row["level"] == level and row["coverage"] is not None for row in rows)
            for level in EXPECTED_TASKS
        }

    return {
        "projectCount": len(projects),
        "expectedTaskCounts": EXPECTED_TASKS,
        "availableTaskCounts": available(tasks),
        "availableBranchTaskCounts": available(branch_tasks),
        "coverageDefinition": "L0/L1 cover whole repositories; L2/L3 cover target files and functions. L2/L3 line coverage uses the target-scope rerun. Branch coverage uses the separate branch reports and is unavailable for Go.",
        "projects": projects,
        "tasks": tasks,
        "branchTasks": branch_tasks,
    }


def prompt_quality_score(row: dict[str, Any]) -> float | None:
    if isinstance(row.get("scores"), dict):
        values = [float(value["score"]) for value in row["scores"].values() if isinstance(value, dict) and "score" in value]
        return statistics.mean(values) if values else None
    return float(row["score"]) if row.get("score") is not None else None


def parse_embedded_json(path: Path) -> dict[str, Any] | None:
    text = path.read_text(encoding="utf-8", errors="replace").strip()
    text = re.sub(r"^```(?:json)?\s*", "", text)
    text = re.sub(r"\s*```$", "", text)
    try:
        value = json.loads(text)
        return value if isinstance(value, dict) else None
    except json.JSONDecodeError:
        match = re.search(r"\{.*\}", text, re.S)
        if not match:
            return None
        try:
            value = json.loads(match.group(0))
            return value if isinstance(value, dict) else None
        except json.JSONDecodeError:
            return None


def build_prompt_quality(level: str) -> dict[str, Any]:
    dirname, judges = PROMPT_QUALITY[level]
    by_task: dict[str, dict[str, Any]] = {}
    for judge in judges:
        base = FINAL / dirname / judge
        judge_rows: dict[str, tuple[dict[str, Any], Path]] = {}
        for path in sorted(base.glob("*/*/*.raw.md")):
            row = parse_embedded_json(path)
            if row:
                task_id = f"{path.parts[-3]}/{path.parts[-2]}/{path.name.removesuffix('.raw.md')}"
                judge_rows[task_id] = (row, path)
        for path in sorted(base.glob("*/*/*.json")):
            row = load_json(path)
            task_id = row.get("task")
            if task_id:
                judge_rows.setdefault(task_id, (row, path))
        for task_id, (row, path) in sorted(judge_rows.items()):
            language, project, _ = task_id.split("/", 2)
            record = by_task.setdefault(task_id, {
                "level": level,
                "language": language,
                "project": project,
                "taskId": task_id,
                "judges": {},
            })
            record["judges"][JUDGE_LABELS[judge]] = {
                "score": round_value(prompt_quality_score(row)),
                "completeEnough": row.get("complete_enough"),
                "descriptionPresent": row.get("description_present", row.get("descriptions_present")),
                "sourceLink": source_link(path),
            }

    reevaluations = load_json(PROMPT_QUALITY_REEVALUATIONS).get(level, {})
    expected_judges = {JUDGE_LABELS[judge] for judge in judges}
    for task_id, scores in reevaluations.items():
        if task_id not in by_task or scores.keys() != expected_judges:
            raise ValueError(f"Invalid prompt-quality reevaluation for {level}: {task_id}")
        by_task[task_id]["judges"] = {
            judge: {
                "score": row["score"],
                "completeEnough": row["completeEnough"],
                "descriptionPresent": True,
                "sourceLink": source_link(PROMPT_QUALITY_REEVALUATIONS),
            }
            for judge, row in scores.items()
        }
    records = [by_task[key] for key in sorted(by_task)]
    return {
        "level": level,
        "taskCount": len(records),
        "judges": [JUDGE_LABELS[judge] for judge in judges],
        "records": records,
    }
