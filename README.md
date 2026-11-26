# MaxData demo

Standalone webpack app for document intake and extraction review. Switch between EXT3 (CUC Generator Building) and SV42 (Emergency Hospital) in Intake’s project folders or Review’s header. Both pages show locations in a searchable hierarchy. Review lets you browse datasets, inspect source citations, and export the active dataset as CSV.

## Run locally

```sh
npm ci
npm start
```

Open `http://localhost:3000/` and use **Use demo** to fill the sign-in form. `npm run build` writes the static site to `dist/`. The demo runs without a backend.

## Data

`data/raw/` contains the Teams file inventory, extracted workbooks and CSVs, and location JSON files. `src/data/` contains the generated bundle manifest, file trees, and review datasets. The demo includes source citations and file paths. Source files are outside the repository.

Regenerate and validate the bundled data with Python and `openpyxl`:

```sh
python3 -m pip install openpyxl
python3 scripts/build_data.py
python3 scripts/check_data.py
```
