"""Run with toolbox run -c dev -- uv run --with openpyxl python scripts/build_data.py."""

import csv
import json
import re
from collections import defaultdict
from pathlib import Path, PurePosixPath

from openpyxl import load_workbook


ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data/raw"
OUTPUT = ROOT / "src/data"
EXT3_EXTRACTS = "ext3_extractions_with_attributes.xlsx"
EXT3_PARTS = "cuc_spare_parts_list.xlsx"
EXT3_PLANS = "JobPlans_PM.xlsx"
SV42_ASSETS = "equipments_extracted.csv"
SV42_PLANS = "job-plans-23-volumes-2026-11-08.csv"

LABELS = {
    "id": "ID",
    "asset_id": "Asset ID",
    "package_id": "Package ID",
    "pm_id": "PM ID",
    "pm_description": "PM Description",
    "jp_id": "Job Plan ID",
    "jp_description": "Job Plan Description",
    "task_no": "Task Number",
    "qty": "Quantity",
    "source_doc": "Source Document",
}


def clean(value):
    return (value.strip() or None) if isinstance(value, str) else value


def number(value):
    return int(value) if value and value.isdecimal() else value


def xlsx_rows(filename, *sheets):
    wb = load_workbook(RAW / filename, read_only=True, data_only=True)
    try:
        data = []
        for sheet in sheets:
            rows = iter(wb[sheet].values)
            headers = next(rows)
            data.append([
                {key: clean(value) for key, value in zip(headers, row)}
                for row in rows if any(value is not None for value in row)
            ])
        return data
    finally:
        wb.close()


def csv_rows(filename):
    with (RAW / filename).open(encoding="utf-8-sig", newline="") as stream:
        return [
            {key.strip(): clean(value) for key, value in row.items()}
            for row in csv.DictReader(stream)
        ]


def locations_dataset(filename, code_header, note_header):
    raw = json.loads((RAW / filename).read_text(encoding="utf-8"))
    rows = [
        {
            "id": clean(row["Location"]),
            "location": clean(row["Location"]),
            "parent": clean(row["Parent"]),
            "description": clean(row["Description"]),
            "location_code": clean(row[code_header]),
            "encoding_note": clean(row[note_header]),
        }
        for row in raw
    ]
    return filename, rows


def add_paths(node, path, files):
    node["path"] = path
    if node["type"] == "file":
        files[node["name"]].append(path)
    for child in node["children"] or []:
        add_paths(child, f"{path}/{child['name']}" if path else child["name"], files)


def add_source_paths(rows, files):
    for row in rows:
        doc = row.get("source_doc")
        if "source_doc" in row:
            matches = files.get(PurePosixPath(doc).name, []) if doc else []
            row["source_path"] = matches[0] if len(matches) == 1 else None


def joined(values, separator=", "):
    return separator.join(dict.fromkeys(value for value in values if value)) or None


def ext3_jobplans():
    # Dropped contains excluded source rows.
    plans, tasks, pms, sequences = xlsx_rows(EXT3_PLANS, "JobPlan", "JobTask", "PM", "PMSeq")
    plans_by_id = {plan["JPNUM"]: plan for plan in plans}
    pm_by_id = {pm["PMNUM"]: pm for pm in pms}
    assignments = defaultdict(dict)
    for pm in pms:
        assignments[pm["JPNUM"]][pm["PMNUM"]] = (pm["FREQUENCY"], pm["FREQUNIT"])
    for sequence in sequences:
        pm = pm_by_id[sequence["PMNUM"]]
        # PM sequence interval counts base PM cycles.
        frequency = pm["FREQUENCY"] * sequence["PMSEQUENCE.INTERVAL"]
        assignments[sequence["PMSEQUENCE.JPNUM"]][pm["PMNUM"]] = (frequency, pm["FREQUNIT"])

    rows = []
    for task in tasks:
        jp_id = task["JPNUM"]
        task_no = task["JOBTASK.JPTASK"]
        plan = plans_by_id[jp_id]
        pm_schedule = assignments[jp_id]
        (frequency, unit), = set(pm_schedule.values())
        plan_details = plan["DESCRIPTION_LONGDESCRIPTION"]
        assets = plan_details.rsplit("\nAssets: ", 1)[1].split(" | Source: ", 1)[0]
        details = task["JOBTASK.DESCRIPTION_LONGDESCRIPTION"]
        # First citation supplies the display fields. Details retain every citation.
        citation = re.search(
            r"^(.*?) \| Frequency: (.*?) \| Source: (\S+) p\.(\d+) row (\d+)$",
            details,
            re.MULTILINE,
        )
        equipment, frequency_text, manual, page, row = citation.groups()
        action = details[:citation.start()].removeprefix("Action: ").split("\nNotes: ", 1)[0].strip()
        rows.append({
            "id": f"{jp_id}-{task_no}",
            "pm_id": joined(pm_schedule),
            "jp_id": jp_id,
            "jp_description": plan["DESCRIPTION"],
            "task_no": task_no,
            "task": action,
            "equipment": clean(equipment),
            "assets": clean(assets),
            "frequency": frequency,
            "frequency_unit": unit,
            "frequency_text": frequency_text,
            "manual": manual,
            "page": int(page),
            "row": int(row),
            "craft": task["CRAFT"],
            "task_details": details,
            "source_doc": f"{manual}.pdf",
            "source_page": int(page),
        })
    return rows


def ext3_datasets():
    assets, classes = xlsx_rows(EXT3_EXTRACTS, "assets", "classes")
    spareparts, = xlsx_rows(EXT3_PARTS, "spare_parts")

    # Two rows contain citations only.
    # Header "attribute values" -> attribute_values.
    assets = [
        {key.replace(" ", "_"): value for key, value in row.items()}
        for row in assets if row["asset_id"] is not None
    ]
    for row in assets:
        if re.fullmatch(r"1150R1-[\w-]+", row["source_doc"] or ""):
            row["source_doc"] += ".pdf"
        if row["model"] == "-":
            row["model"] = None

    classes = [
        {
            "id": f"{row['Class Name']}:{row['Attribute Name']}",
            "class_name": row["Class Name"],
            "class_description": row["Class Description"],
            "attribute_name": row["Attribute Name"],
            "unit": row["Unit"],
            "type": row["Type"],
        }
        for row in classes
    ]
    return {
        "assets": (f"{EXT3_EXTRACTS}#assets", [{"id": row["asset_id"], **row} for row in assets]),
        "locations": locations_dataset("ext3_locations.json", "Location Encoding", "Encoding Remarks"),
        "jobplans": (f"{EXT3_PLANS}#JobTask", ext3_jobplans()),
        "spareparts": (f"{EXT3_PARTS}#spare_parts", [{"id": row["part_id"], **row} for row in spareparts]),
        "classes": (f"{EXT3_EXTRACTS}#classes", classes),
    }


def sv42_aliases(*values):
    return next((value for value in values if value and value != "-"), None)


def sv42_datasets():
    assets = []
    for index, row in enumerate(csv_rows(SV42_ASSETS), 1):
        asset_id = f"SV42-{index:04}"
        assets.append({
            "id": asset_id,
            "asset_id": asset_id,
            "system": row["system"],
            "subsystem": row["subsystem"],
            "item": None,
            "class": None,
            "tag": sv42_aliases(row["Item ID/Tag No."], row["Tag Num"]),
            "qty": number(row["quantity"]),
            "brand": sv42_aliases(row["brand"], row["Manufacturer"]),
            "model": sv42_aliases(row["model"], row["Model Num"]),
            "location": row["location"],
            "location_code": row["location_code"],
            "location_description": row["Location DESCRIPTION"],
            "package_id": row["Package NUM"],
            "source_doc": row["file"],
            "source_page": number(row["page"]),
        })

    assignments = defaultdict(list)
    for row in csv_rows(SV42_PLANS):
        assignments[row["jp_id"], number(row["jp_task"])].append(row)
    jobplans = []
    for (jp_id, task_no), rows in assignments.items():
        row = rows[0]
        jobplans.append({
            "id": f"{jp_id}-{task_no}",
            "pm_id": joined(assignment["pm_id"] for assignment in rows),
            "jp_id": jp_id,
            "jp_description": row["jp_description"],
            "task_no": task_no,
            "task": row["task"],
            "equipment": joined((assignment["equipment"] for assignment in rows), " | "),
            "assets": None,
            "frequency": number(row["frequency"]),
            "frequency_unit": row["frequency_unit"],
            "frequency_text": row["frequency_text"],
            "manual": row["manual"],
            "page": number(row["page"]),
            "row": number(row["row"]),
            "pm_description": joined((assignment["pm_description"] for assignment in rows), " | "),
            "source_doc": f"{row['manual']}.pdf",
            "source_page": number(row["page"]),
        })
    return {
        "assets": (SV42_ASSETS, assets),
        "locations": locations_dataset("sv42_locations.json", "Location Code", "Encoding Note"),
        "jobplans": (SV42_PLANS, jobplans),
    }


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )


def main():
    trees = json.loads((RAW / "files.json").read_text(encoding="utf-8"))["files"]
    bundles = [
        ("EXT3", "CUC Generator Building", "CUC", "Generator Building", ext3_datasets()),
        ("SV42", "Emergency Hospital", "Service Building", "Emergency Hospital", sv42_datasets()),
    ]
    manifest = []
    for bundle_id, name, site, facility, datasets in bundles:
        tree = next(node for node in trees if node["name"] == bundle_id)
        files = defaultdict(list)
        add_paths(tree, "", files)
        folder = OUTPUT / bundle_id
        write_json(folder / "tree.json", tree)
        counts = {"files": tree["files_count"]}
        for dataset, (source, rows) in datasets.items():
            add_source_paths(rows, files)
            columns = [
                {"key": key, "label": LABELS.get(key, key.replace("_", " ").title())}
                for key in dict.fromkeys(key for row in rows for key in row)
            ]
            write_json(folder / f"{dataset}.json", {"source": source, "columns": columns, "rows": rows})
            counts[dataset] = len(rows)
        manifest.append({
            "id": bundle_id,
            "name": name,
            "site": site,
            "facility": facility,
            "datasets": ["tree", *datasets],
            "counts": counts,
        })
    write_json(OUTPUT / "manifest.json", {"bundles": manifest})


if __name__ == "__main__":
    main()
