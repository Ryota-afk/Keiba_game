import json,collections,sys
sys.path.insert(0,'/tmp/claude-0/-home-user/8710e87f-1c8d-5dd1-beac-9ef7f5207b91/scratchpad/jockeys/scripts')
import races
from aliases import canon, canon_y
OUT='/tmp/claude-0/-home-user/8710e87f-1c8d-5dd1-beac-9ef7f5207b91/scratchpad/jockeys/out/'
J=collections.defaultdict(lambda:{'raw':collections.Counter(),'years':collections.defaultdict(lambda:{'rides':0,'wins':0,'g1Rides':0,'g1Wins':0,'g2Wins':0}),'jumpWins':0,'arabWins':0,'jumpRides':0,'arabRides':0})
for y,k,t,r in races.races():
  for e in r['entries']:
    raw=e.get('jockey')
    if not raw: continue
    n=canon_y(raw,y); j=J[n]; j['raw'][raw]+=1
    win=(e.get('pos') or '').startswith('1着')
    if k=='flat':
      s=j['years'][y]; s['rides']+=1
      if t=='g1': s['g1Rides']+=1
      if win:
        s['wins']+=1
        if t=='g1': s['g1Wins']+=1
        if t=='g2': s['g2Wins']+=1
    elif k=='jump':
      j['jumpRides']+=1; j['jumpWins']+=win
    elif k=='arab':
      j['arabRides']+=1; j['arabWins']+=win
res={}
for n,j in J.items():
  ys=j['years']
  wins=sum(s['wins'] for s in ys.values())
  winyears=[y for y,s in ys.items() if s['wins']>0]
  res[n]={'name':n,'rawNames':dict(j['raw']),
    'flatWins':wins,'flatRides':sum(s['rides'] for s in ys.values()),
    'g1Wins':sum(s['g1Wins'] for s in ys.values()),
    'firstWinYear':min(winyears) if winyears else None,'lastWinYear':max(winyears) if winyears else None,
    'firstRideYear':min(ys) if ys else None,'lastRideYear':max(ys) if ys else None,
    'jumpWins':j['jumpWins'],'arabWins':j['arabWins'],'jumpRides':j['jumpRides'],'arabRides':j['arabRides'],
    'byYear':{str(y):dict(s) for y,s in sorted(ys.items())}}
json.dump(res,open(OUT+'all_jockeys_stats.json','w'),ensure_ascii=False,indent=0)
w=[v for v in res.values() if v['flatWins']>0]
print('jockeys total',len(res),'flat graded winners',len(w))
print('jump/arab-only winners',len([v for v in res.values() if v['flatWins']==0 and (v['jumpWins'] or v['arabWins'])]))
