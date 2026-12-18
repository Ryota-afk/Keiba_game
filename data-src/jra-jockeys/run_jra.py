import sys,json; sys.path.insert(0,'/tmp/claude-0/-home-user/8710e87f-1c8d-5dd1-beac-9ef7f5207b91/scratchpad/jockeys/scripts')
import jra
O='/tmp/claude-0/-home-user/8710e87f-1c8d-5dd1-beac-9ef7f5207b91/scratchpad/jockeys/out/'
s=json.load(open(O+'all_jockeys_stats.json'))
win={n for n,v in s.items() if v['flatWins']>0}
ret=json.load(open(O+'jra_retired.json')); cur=json.load(open(O+'jra_current_index.json'))
todo=[(r['name'],r['cname'],'retired') for r in ret if r['name'] in win and r['cname']]+[(c['name'],c['cname'],'current') for c in cur if c['name'] in win]
print(len(todo),flush=True)
out={}
for n,c,k in todo:
  p=jra.profile(c); p['list']=k; out[n]=p
json.dump(out,open(O+'jra_profiles.json','w'),ensure_ascii=False,indent=0)
print('done',sum(1 for p in out.values() if p['firstLicense']))
