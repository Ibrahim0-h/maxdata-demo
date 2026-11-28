"""Validate the generated demo data with python scripts/check_data.py."""

import json
import re
import sys
from collections import defaultdict
from pathlib import Path, PurePosixPath


OUTPUT = Path(__file__).resolve().parents[1] / "src/data"
SOURCES = {
    "EXT3": {
        "assets": "ext3_extractions_with_attributes.xlsx#assets",
        "locations": "ext3_locations.json",
        "jobplans": "JobPlans_PM.xlsx#JobTask",
        "spareparts": "cuc_spare_parts_list.xlsx#spare_parts",
        "classes": "ext3_extractions_with_attributes.xlsx#classes",
    },
    "SV42": {
        "assets": "equipments_extracted.csv",
        "locations": "sv42_locations.json",
        "jobplans": "job-plans-23-volumes-2026-11-08.csv",
    },
}
CITATION = {"source_doc", "source_page", "source_path"}
REQUIRED_KEYS = {
    "assets": {
        "asset_id", "system", "subsystem", "item", "class", "tag", "qty",
        "brand", "model", "location", "location_code",
    } | CITATION,
    "locations": {"location", "parent", "description", "location_code", "encoding_note"},
    "jobplans": {
        "pm_id", "jp_id", "jp_description", "task_no", "task", "equipment", "assets",
        "frequency", "frequency_unit", "frequency_text", "manual", "page", "row",
    } | CITATION,
    "spareparts": CITATION,
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def read_json(path):
    with (OUTPUT / path).open(encoding="utf-8") as stream:
        return json.load(stream)


def nonblank(value):
    return isinstance(value, str) and bool(value.strip())


def check_tree(node, path, files, seen):
    context = path or node["name"]
    require(set(node) == {"name", "type", "files_count", "children", "path"}, f"{context}: invalid tree keys")
    require(node["path"] == path and path not in seen, f"{context}: invalid or duplicate path")
    require(nonblank(node["name"]) and "/" not in node["name"], f"{context}: invalid name")
    seen.add(path)
    if node["type"] == "file":
        require(node["files_count"] is None and node["children"] is None, f"{context}: invalid file metadata")
        files[node["name"]].append(path)
        return 1

    require(node["type"] == "directory" and isinstance(node["children"], list), f"{context}: invalid directory")
    count = 0
    for child in node["children"]:
        child_path = f"{path}/{child['name']}" if path else child["name"]
        count += check_tree(child, child_path, files, seen)
    require(type(node["files_count"]) is int and node["files_count"] == count, f"{context}: incorrect files_count")
    return count


def check_dataset(data, dataset, source, files):
    require(set(data) == {"source", "columns", "rows"} and data["source"] == source,
            "invalid dataset keys or source")
    require(isinstance(data["columns"], list) and isinstance(data["rows"], list), "invalid columns or rows")
    keys = set()
    for column in data["columns"]:
        require(set(column) == {"key", "label"} and nonblank(column["label"]), "invalid column")
        key = column["key"]
        require(re.fullmatch(r"[a-z][a-z0-9]*(?:_[a-z0-9]+)*", key) and key not in keys,
                f"invalid or duplicate column {key!r}")
        keys.add(key)
    require(REQUIRED_KEYS.get(dataset, set()) | {"id"} <= keys, "missing required columns")

    ids = set()
    tasks = set()
    cited = matched = 0
    for row in data["rows"]:
        row_id = row.get("id")
        require(nonblank(row_id) and row_id not in ids, f"invalid or duplicate row ID {row_id!r}")
        ids.add(row_id)
        require(row.keys() <= keys, f"{row_id}: row keys absent from columns")
        require(REQUIRED_KEYS.get(dataset, set()) <= row.keys(), f"{row_id}: missing required fields")
        require(all(not isinstance(value, str) or value.strip() for value in row.values()),
                f"{row_id}: blank strings must be null")
        if dataset == "jobplans":
            task = (row["jp_id"], row["task_no"])
            require(task not in tasks, f"{row_id}: duplicate job-plan task")
            tasks.add(task)
        if CITATION & row.keys():
            require(CITATION <= row.keys(), f"{row_id}: incomplete source citation")
            doc = row["source_doc"]
            require(doc is None or nonblank(doc), f"{row_id}: invalid source_doc")
            matches = files.get(PurePosixPath(doc).name, []) if doc else []
            expected_path = matches[0] if len(matches) == 1 else None
            require(row["source_path"] == expected_path, f"{row_id}: incorrect source_path")
            cited += doc is not None
            matched += expected_path is not None
    return len(ids), cited, matched


def main():
    manifest = read_json("manifest.json")
    require(set(manifest) == {"bundles"} and isinstance(manifest["bundles"], list), "invalid manifest")
    bundles = manifest["bundles"]
    require(len(bundles) == 2 and {bundle["id"] for bundle in bundles} == SOURCES.keys(), "invalid bundle IDs")
    output = []
    expected_files = {"manifest.json"}
    for bundle in bundles:
        bundle_id = bundle["id"]
        require(set(bundle) == {"id", "name", "site", "facility", "datasets", "counts"}, "invalid bundle keys")
        require(all(nonblank(bundle[key]) for key in ("name", "site", "facility")), "invalid bundle labels")
        sources = SOURCES[bundle_id]
        datasets = bundle["datasets"]
        require(len(datasets) == len(sources) + 1 and set(datasets) == sources.keys() | {"tree"},
                f"{bundle_id}: incorrect datasets")
        counts = bundle["counts"]
        require(counts.keys() == sources.keys() | {"files"} and all(type(n) is int for n in counts.values()),
                f"{bundle_id}: invalid counts")
        expected_files.update(f"{bundle_id}/{dataset}.json" for dataset in datasets)

        tree = read_json(f"{bundle_id}/tree.json")
        require(tree["name"] == bundle_id and tree["type"] == "directory", "invalid bundle tree root")
        files = defaultdict(list)
        count = check_tree(tree, "", files, set())
        require(count == counts["files"], f"{bundle_id}: incorrect manifest file count")
        output.append((bundle_id, "files", count, "—"))
        for dataset, source in sources.items():
            path = f"{bundle_id}/{dataset}.json"
            try:
                count, cited, matched = check_dataset(read_json(path), dataset, source, files)
                require(count == counts[dataset], "incorrect manifest row count")
            except (ValueError, KeyError, TypeError, AttributeError) as error:
                raise ValueError(f"{path}: {error}") from error
            rate = f"{matched}/{cited} ({matched / cited:.1%})" if cited else "—"
            output.append((bundle_id, dataset, count, rate))
    require(expected_files == {path.relative_to(OUTPUT).as_posix() for path in OUTPUT.rglob("*.json")},
            "unexpected JSON files in src/data")

    print(f"{'Bundle':<8} {'Dataset':<12} {'Count':>6}  Source paths matched")
    for bundle_id, dataset, count, rate in output:
        print(f"{bundle_id:<8} {dataset:<12} {count:>6}  {rate}")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
        sys.exit(f"Data check failed: {error}")
