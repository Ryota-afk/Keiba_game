import sys,json,re
sys.path.insert(0,'/tmp/claude-0/-home-user/8710e87f-1c8d-5dd1-beac-9ef7f5207b91/scratchpad/jockeys/scripts')
import fetch
OUT='/tmp/claude-0/-home-user/8710e87f-1c8d-5dd1-beac-9ef7f5207b91/scratchpad/jockeys/out/'
stats=json.load(open(OUT+'all_jockeys_stats.json'))
names=[n for n,v in stats.items() if v['flatWins']>0]
extra=sys.argv[1:]  # 追加で引くタイトル
def batch_get(titles):
  out={}
  for i in range(0,len(titles),10):
    d=fetch.wiki_api({'action':'query','prop':'revisions','rvprop':'content','rvslots':'main','redirects':1,'titles':'|'.join(titles[i:i+10])})
    q=d['query']
    norm={x['from']:x['to'] for x in q.get('normalized',[])}
    red={x['from']:x['to'] for x in q.get('redirects',[])}
    pages={p['title']:p for p in q['pages']}
    for t in titles[i:i+10]:
      tt=norm.get(t,t); tt=red.get(tt,tt)
      p=pages.get(tt)
      if not p or p.get('missing'): out[t]=None
      else: out[t]={'title':p['title'],'content':p['revisions'][0]['slots']['main']['content']}
  return out
if __name__=='__main__':
  ts=extra if extra else [n for n in names if not re.match(r'^[A-Z]\.',n)]
  res=batch_get(ts)
  old={}
  try: old=json.load(open(OUT+'wiki_pages.json'))
  except Exception: pass
  old.update(res)
  json.dump(old,open(OUT+'wiki_pages.json','w'),ensure_ascii=False)
  print(len(ts),'missing',sum(1 for v in res.values() if v is None))
