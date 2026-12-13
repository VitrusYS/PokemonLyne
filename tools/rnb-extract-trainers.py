# Extracts the trainer teams from Run & Bun's official "Trainer Battles" spreadsheet (the owner's
# upload; never committed) into JSON for tools/rnb-compare-trainers.ts. Needs openpyxl.
#   python3 tools/rnb-extract-trainers.py "Trainer Battles.xlsx" tools/_scratch/tb.json
import openpyxl, json, sys
wb=openpyxl.load_workbook(sys.argv[1])
out=[]
for ws in wb.worksheets:
  if 'Split' not in ws.title and 'League' not in ws.title: continue
  rows=[[ (c if isinstance(c,(str,int,float)) else None) for c in r] for r in ws.iter_rows(values_only=True)]
  section=None; i=0; cur=None
  while i<len(rows):
    r=rows[i]; vals=[c for c in r if c not in (None,'')]
    a=r[0] if r else None
    if a=='Name':
      cur={'split':ws.title,'section':section,'name':str(vals[1]).strip() if len(vals)>1 else '','mons':[]}
      sp=rows[i+2]; lv=rows[i+3]; it=rows[i+4]; ab=rows[i+5]; na=rows[i+6]; mv=[rows[i+7],rows[i+8],rows[i+9],rows[i+10]]
      for col in range(1,8):
        s=sp[col] if col<len(sp) else None
        if not s: continue
        def g(row): 
          v=row[col] if col<len(row) else None
          return str(v).strip() if v not in (None,'') else ''
        cur['mons'].append({'species':str(s).strip(),'level':g(lv),'item':g(it),'ability':g(ab),'nature':g(na),'moves':[x for x in (g(m) for m in mv) if x]})
      out.append(cur); i+=11; continue
    if len(vals)==1 and a and a not in ('Pokémon',): section=str(a).strip()
    i+=1
json.dump(out,open(sys.argv[2],'w'),indent=1,ensure_ascii=False)
print(len(out))
