import json
O='/tmp/claude-0/-home-user/8710e87f-1c8d-5dd1-beac-9ef7f5207b91/scratchpad/jockeys/out/'
rows=json.load(open(O+'jockeys_graded_winners.json'))
for r in rows:
  if r['category'] not in('JRA','地方・海外→JRA移籍','外国（JRA通年免許）'): continue
  d=r['firstLicenseAny'] or r['jraDebut']; e=r['jraRetire'] or 2026
  if not d: continue
  out=[(y,s['rides'],s['wins']) for y,s in r['byYear'].items() if int(y)<d or int(y)>e]
  if out: print(r['name'],d,e,out)
