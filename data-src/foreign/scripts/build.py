import sys,collections,re,json,csv,gzip,unicodedata,datetime
sys.path.insert(0,'/home/user/Keiba_game/data-src/jra-jockeys')
sys.path.insert(0,'.')
from races import races, strip_grade
from horsepage import parse as hparse, JP
dot=re.compile(r'[.．]')
JALIAS={'J.L.サミン':'J.サミン','M.J.キネーン':'M.キネーン','W.H.カーソン':'W.カーソン','W.R.スウィンバーン':'W.スウィンバーン',
 'S.コーセン':'S.コーゼン','C.S.ナカタニ':'C.ナカタニ','J.A.サントス':'J.サントス','S.スミヨン':'C.スミヨン','L.オサリバン':'L.A.オサリバン'}
EXTRA_FOREIGN_TRAINERS={'ハンティンドン卿'}  # Wikipedia照合で見つかった頭文字の形でない外国の調教師
JRA_FROM={'C.ルメール':'2015-03-01','M.デムーロ':'2015-03-01'}
def jn(j): return JALIAS.get(j,j)
def is_foreign_horse(e): t=e.get('trainer') or ''; return bool(dot.search(t)) or t in EXTRA_FOREIGN_TRAINERS
def jockey_kind(j,date):
  if not dot.search(j): return '日本'
  if j in JRA_FROM and date>=JRA_FROM[j]: return 'JRA所属（外国出身）'
  return '外国'
def nm(s):
  s=unicodedata.normalize('NFKC',s); s=re.sub(r'\[FLAG:[^\]]*\]','',s); s=re.sub(r'[\s・ー―‐-]','',s); return s.replace('ヴ','ブ')
def wdate(s):
  m=re.search(r'(\d{4})年\s*(\d+)月\s*(\d+)日',s); return f'{int(m.group(1)):04d}-{int(m.group(2)):02d}-{int(m.group(3)):02d}' if m else None
W=[d for d in json.load(open('wiki_foreign.json')) if '大井' not in d['_race'] and 'ジャンプ' not in d['_race']]
def wiki_find(date,name):
  c=[d for d in W if nm(d['参戦馬名'])==nm(name) and wdate(d['施行日']) and wdate(d['施行日'])[:4]==date[:4]]
  ex=[d for d in c if wdate(d['施行日'])==date]
  return (ex or c or [None])[0]
WURL='https://ja.wikipedia.org/wiki/海外調教馬による日本への遠征'
# ---------- all flat graded rides
rides=[]
for y,k,tier,r in races():
  if k!='flat': continue
  name,grade=strip_grade(r['name'])
  for e in r['entries']:
    m=re.match(r'(\d+)着',e['pos'])
    rides.append(dict(year=y,date=r['date'],race=name,tier=tier,pos=int(m.group(1)) if m else e['pos'],horse=e['name'],sexAge=e['sexAge'],
      jockey=jn(e['jockey']),jockey_raw=e['jockey'],trainer=e['trainer'],foreign_horse=is_foreign_horse(e),href=e['horseHref'],file=r['file'],course=r['course']))
# ---------- 1. foreign horses top5
DATE_NOTE={('1992-11-28','ジャパンカップ'):'優駿達の蹄跡の日付は1992-11-28だが、Wikipedia日本語版は1992年11月29日（日曜）。29日が正しいと見られる'}
fh=[x for x in rides if x['foreign_horse'] and isinstance(x['pos'],int) and x['pos']<=5]
out=[]
for x in fh:
  d=wiki_find(x['date'],x['horse'])
  info={}
  if x['href']: info,_=hparse(x['href'])
  tcountry=re.search(r'（([^）]+)）\s*$',info.get('調教師','')) 
  notes=[]
  if (x['date'],x['race']) in DATE_NOTE: notes.append(DATE_NOTE[(x['date'],x['race'])])
  if x['horse']=='サプレザ' and x['year']==2010: notes.append('性齢は優駿達の蹄跡では牝4だが、2009年に牝4なので2010年は牝5が正しい（データの誤り）')
  if x['trainer'] in ('Rd.コレ','Rb.コレ'): notes.append('調教師の頭文字が2文字（Rd.）で、本体の推定（頭文字1文字の形）から漏れていた')
  wp=None
  if d:
    m=re.match(r'(\d+)',d['着順']); wp=int(m.group(1)) if m else d['着順']
    if wp!=x['pos']: notes.append(f"Wikipediaの着順{d['着順']}")
  flag=re.search(r'\[FLAG:([^\]]*)\]',d['参戦馬名']).group(1) if d else ''
  ev=[]
  if d: ev.append(f'Wikipedia「海外調教馬による日本への遠征」に{flag}の旗・同じ着順で掲載')
  if tcountry: ev.append(f'優駿達の蹄跡の馬のページの調教師欄「{info.get("調教師")}」')
  elif x['href']: ev.append(f'優駿達の蹄跡の馬のページの調教師欄「{info.get("調教師","")}」（国の表記なし）')
  else: ev.append('優駿達の蹄跡に馬のページなし')
  by=x['year']-int(re.search(r'\d+',x['sexAge']).group())
  if x['horse']=='サプレザ': by=2005
  out.append(dict(年=x['year'],日付=x['date'],レース名=x['race'],格=x['tier'],着順=x['pos'],馬名=x['horse'],性齢=x['sexAge'],生年=by,
    調教国=flag,調教師=x['trainer'],騎手=x['jockey_raw'],騎手の区分=jockey_kind(x['jockey'],x['date']),
    調べた根拠=' ／ '.join(ev),注記=' '.join(notes),優駿達の蹄跡の馬のページ=('https://ahonoora.com/'+x['href']) if x['href'] else '',結果表=('https://ahonoora.com/'+x['file'])))
out.sort(key=lambda r:(r['日付'],r['着順']))
with open('foreign_horses.csv','w',newline='') as f:
  w=csv.DictWriter(f,fieldnames=list(out[0].keys())); w.writeheader(); w.writerows(out)
json.dump(out,open('foreign_horses.json','w'),ensure_ascii=False)
print('foreign top5',len(out),'horses',len({(r['馬名'],r['生年']) for r in out}),collections.Counter(r['騎手の区分'] for r in out))
print(collections.Counter(r['レース名'] for r in out))
print('no wiki',[r['馬名'] for r in out if 'Wikipedia' not in r['調べた根拠']])
print('trainer field w/o country',[(r['馬名'],r['調べた根拠']) for r in out if '国の表記なし' in r['調べた根拠']])
json.dump(rides,open('rides.json','w'),ensure_ascii=False)
