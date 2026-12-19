# Extracts Run & Bun's official "Move Changes" spreadsheet (the owner's upload; never committed)
# into JSON for tools/rnb-compare-moves.ts. Needs openpyxl.
#   python3 tools/rnb-extract-moves.py "Move Changes.xlsx" tools/_scratch/moves.json
import openpyxl, json, sys
ws = openpyxl.load_workbook(sys.argv[1]).worksheets[0]
rows = [list(r) for r in ws.iter_rows(values_only=True)]
head = [str(c).strip() if c else '' for c in rows[0]]
stats, effects = [], []
for r in rows[1:]:
    cells = [str(c).strip() if c not in (None, '') else '' for c in r]
    if cells[0]:
        stats.append(dict(zip(['move', 'bp', 'pp', 'accuracy', 'chance', 'type'], cells[:6])))
    rest = [c for c in cells[6:] if c]
    if len(rest) >= 2:
        effects.append({'move': rest[0], 'change': rest[1]})
json.dump({'stats': stats, 'effects': effects}, open(sys.argv[2], 'w'), indent=1, ensure_ascii=False)
print(len(stats), len(effects))
