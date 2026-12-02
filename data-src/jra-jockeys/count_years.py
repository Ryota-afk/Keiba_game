import json,re
O='/tmp/claude-0/-home-user/8710e87f-1c8d-5dd1-beac-9ef7f5207b91/scratchpad/jockeys/out/'
rows=json.load(open(O+'jockeys_graded_winners.json'))
JRAC=('JRA','地方・海外→JRA移籍','外国（JRA通年免許）')
def month_of(r):
  d=r.get('jraRetireDate') or ''
  m=re.search(r'(\d{4})[-年](\d+)',d); return int(m.group(2)) if m else None
res={}
for Y in (1974,1984,1994,2004,2014,2024):
  act=[r for r in rows if r['category'] in JRAC and r['jraDebut']<=Y and (r['jraRetire'] is None or r['jraRetire']>=Y)]
  strict=[r for r in act if not (r['jraRetire']==Y and (month_of(r) or 12)<=3)]
  won_by=[r for r in act if r['firstWinYear']<=Y]
  guess=[r for r in rows if r['category']=='JRA（推測）' and r['firstRideYearInData']<=Y<=r['lastRideYearInData']]
  foreign=[r for r in rows if r['category'].startswith('外国（短期') and str(Y) in r['byYear']]
  res[Y]={'active':len(act),'activeExclRetiredByMar':len(strict),'alreadyWonByThatYear':len(won_by),'pct126':round(len(act)/126*100,1),
          'pct126strict':round(len(strict)/126*100,1),'jraGuessByDataYears':len(guess),'shortTermForeignRidingThatYear':len(foreign),
          'names':sorted(r['name'] for r in act)}
  print(Y,{k:v for k,v in res[Y].items() if k!='names'})
json.dump(res,open(O+'active_counts.json','w'),ensure_ascii=False,indent=1)
