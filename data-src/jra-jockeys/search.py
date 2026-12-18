import sys,json
sys.path.insert(0,'/tmp/claude-0/-home-user/8710e87f-1c8d-5dd1-beac-9ef7f5207b91/scratchpad/jockeys/scripts')
import fetch
out={}
for n in sys.argv[1:]:
  d=fetch.wiki_api({'action':'query','list':'search','srsearch':f'"{n}"','srlimit':5,'srnamespace':0})
  out[n]=[(x['title'],x['snippet'][:80]) for x in d['query']['search']]
  print(n,out[n])
json.dump(out,open('/tmp/claude-0/-home-user/8710e87f-1c8d-5dd1-beac-9ef7f5207b91/scratchpad/jockeys/out/search_'+sys.argv[1]+'.json','w'),ensure_ascii=False)
