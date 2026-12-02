import json,re,sys
P='/tmp/claude-0/-home-user/8710e87f-1c8d-5dd1-beac-9ef7f5207b91/scratchpad/persona/'
c=json.load(open(P+'wiki_misc.json'))['フェアプレー賞']
i=c.find('=== 受賞者 ==='); t=c[i:]
t=re.sub(r'<ref[^>/]*/>','',t); t=re.sub(r'<ref[^>]*>.*?</ref>','',t,flags=re.S)
fp={}  # name -> set(years)
region=None
for line in t.split('\n'):
    if line.startswith('==== '): region=line.strip('= ').strip()
    m=re.match(r'^\|\s*\[?\[?(\d{4})年?\]?\]?\s*\|\|(.*)$',line)
    if m and region:
        y=int(m.group(1)); names=m.group(2)
        names=re.sub(r'\[\[(?:[^\]|]*\|)?([^\]]*)\]\]',r'\1',names)
        names=re.sub(r'（.*?）|\(.*?\)','',names)
        for n in re.split(r'[、,，・]',names):
            n=n.strip()
            if n and n!='なし': fp.setdefault(n,set()).add(y)
print(len(fp)); 
cnt=sorted(((len(v),k) for k,v in fp.items()),reverse=True)[:12]; print(cnt)
json.dump({k:sorted(v) for k,v in fp.items()},open(P+'fairplay.json','w'),ensure_ascii=False)
print(sorted({y for v in fp.values() for y in v})[:3], sorted({y for v in fp.values() for y in v})[-3:])
