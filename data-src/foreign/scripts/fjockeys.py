# 4. 掲示板に入った外国馬に乗った外国の騎手（重複を除く）
import json,csv,collections
F=json.load(open('foreign_horses.json')); R=json.load(open('rides.json')); S=json.load(open('short_term.json'))
idx={(r['date'],r['horse']):r for r in R}
st={(x['騎手'],x['年']):x for x in S if x['区分']=='日本の馬にも乗った'}
g=collections.defaultdict(list)
for r in F:
  if r['騎手の区分']!='外国': continue
  j=idx[(r['日付'],r['馬名'])]['jockey']; g[j].append(r)
rows=[]
for j,v in sorted(g.items(),key=lambda x:(min(r['年'] for r in x[1]),x[0])):
  raw=sorted({r['騎手'] for r in v})
  same=[f"{r['年']}" for r in v if (j,r['年']) in st]
  rows.append(dict(騎手=j,データ上の表記='・'.join(raw),乗った回数=len(v),最初の年=min(r['年'] for r in v),最後の年=max(r['年'] for r in v),
    乗った年とレース=' / '.join(f"{r['年']} {r['レース名']} {r['馬名']}（{r['調教国']}）{r['着順']}着" for r in v),
    同じ年に日本の馬にも重賞で乗った年='・'.join(sorted(set(same)))))
with open('foreign_jockeys.csv','w',newline='') as f:
  w=csv.DictWriter(f,fieldnames=list(rows[0].keys())); w.writeheader(); w.writerows(rows)
print('jockeys',len(rows),'rides',sum(x['乗った回数'] for x in rows),'with same-year jp rides',sum(1 for x in rows if x['同じ年に日本の馬にも重賞で乗った年']))
print(collections.Counter(x['乗った回数'] for x in rows))
print([ (x['騎手'],x['乗った回数']) for x in rows if x['乗った回数']>=3])
