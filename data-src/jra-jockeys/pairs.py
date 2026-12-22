import gzip,json,collections,sys
ROOT='/home/user/Keiba_game'
rides=collections.defaultdict(list)
for y in range(1972,2025):
  for r in json.load(gzip.open(f'{ROOT}/data-src/ahonoora/{y}.json.gz')):
    for e in r.get('entries',[]):
      rides[e.get('jockey')].append((r['date'],r['name'],e.get('name'),e.get('trainer'),e.get('pos')))
pairs=[l.split() for l in sys.stdin if l.strip()]
for a,b in pairs:
  ha={x[2] for x in rides[a]}; 
  print('==',a,len(rides[a]),'vs',b,len(rides[b]))
  for x in rides[a][:4]:
    other=[ (y[0],y[1]) for y in rides[b] if y[2]==x[2]]
    print('  ',x, 'horse also ridden by',b,':',other[:3])
