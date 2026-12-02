# 使い方: python3 -I check.py /home/user/Keiba_game
import gzip,csv,json,glob,re,sys,os
from collections import Counter,defaultdict
ROOT=sys.argv[1]; HERE=os.path.dirname(os.path.abspath(__file__))
CODE={'R':'読みを残して字を替えた','M':'意味の近い字に替えた','N':'数字・順番をずらした','S':'字の順を入れ替えた','Q':'季節をずらした','Y':'読みの近い別の名に替えた'}
sur={}
for l in open(HERE+'/surnames.txt',encoding='utf-8'):
    a=l.strip().split('|'); 
    if len(a)==4: assert a[0] not in sur,a; sur[a[0]]=a[1:]
per={}
for l in open(HERE+'/persons.txt',encoding='utf-8'):
    a=l.strip().split('|')
    if len(a)==5: assert a[0] not in per,a; assert a[0].startswith(a[1]),a; per[a[0]]=a[1:]
rows=list(csv.DictReader(gzip.open(ROOT+'/data-src/jra-jockeys/jockeys_graded_winners.csv.gz','rt',encoding='utf-8')))
K=['JRA','地方・海外→JRA移籍','外国（JRA通年免許）']
FOREIGN={'C.ルメール':('C.ラメール','しー・らめーる','ラメール','C.','頭文字を残してカタカナを替えた（ル→ラ）'),
 'M.デムーロ':('M.デモーロ','えむ・でもーろ','デモーロ','M.','頭文字を残してカタカナを替えた（ム→モ）'),
 'D.レーン':('D.レイル','でぃー・れいる','レイル','D.','頭文字を残してカタカナを替えた（レーン→レイル）')}
out=[];miss=[]
for r in rows:
    n=r['騎手（正規の名前）']
    if not(r['区分'] in K or n=='D.レーン'): continue
    if n in FOREIGN:
        f=FOREIGN[n]; out.append([n,f[0],f[1],f[2],f[3],f[4],r['区分'],r['JRAデビュー年'],int(r['重賞勝ち数（平地）'])]); continue
    if n not in per: miss.append(n); continue
    rs,mei,my,mt=per[n]
    if rs not in sur: miss.append('姓:'+rs); continue
    sei,sy,st=sur[rs]
    c,_,ex=mt.partition(':')
    mt2=(CODE[c]+('：'+ex if ex else '')) if c in CODE else mt
    out.append([n,sei+mei,sy+' '+my,sei,mei,'姓：'+st+'／名：'+mt2,r['区分'],r['JRAデビュー年'],int(r['重賞勝ち数（平地）'])])
targets={o[0] for o in out}
print('対象の人数',len(out),'／表に無い',miss,'／余り',[p for p in per if p not in targets])
out.sort(key=lambda o:-o[8])
with open(HERE+'/parody_jockeys.csv','w',encoding='utf-8-sig',newline='') as f:
    w=csv.writer(f); w.writerow(['実名','もじった名前','読み仮名','姓','名','使った手','区分','JRAデビュー年','生涯の重賞勝ち数']); w.writerows(out)
# 実在の名前の集まり
norm=lambda s:re.sub(r'[\s　▲△☆★◇*＊]','',s or '')
real=defaultdict(set)
for r in rows:
    real[norm(r['騎手（正規の名前）'])].add('騎手の表')
    for a in re.split(r'[、,/／;；\s]+',r['表記ゆれの元（データ上の表記:騎乗数）']):
        a=norm(a.split(':')[0]); 
        if a: real[a].add('騎手の表（表記ゆれ）')
for fn in sorted(glob.glob(ROOT+'/data-src/jra-jockeys/*.csv.gz')):
    for r in csv.reader(gzip.open(fn,'rt',encoding='utf-8')):
        if r: real[norm(r[0])].add(os.path.basename(fn))
nrace=0
for fn in sorted(glob.glob(ROOT+'/data-src/ahonoora/*.json.gz')):
    for race in json.load(gzip.open(fn)):
        nrace+=1
        for e in race.get('entries',[]):
            for k in('jockey','trainer'):
                if e.get(k): real[norm(e[k])].add('優駿達の蹄跡:'+k)
src=open(ROOT+'/src/data/derbyPeopleNames.js',encoding='utf-8').read()
for a,b in re.findall(r'"([^"]+)":\s*"([^"]+)"',src):
    real[norm(a)].add('夢のダービーの表（実名）'); real[norm(b)].add('夢のダービーの表（今のもじった名前）')
try:
    for m in re.findall(r'(?:jockey|trainer):\s*"([^"]+)"',open(ROOT+'/src/data/derbyWinners.js',encoding='utf-8').read()): real[norm(m)].add('derbyWinners')
except Exception as e: print('derbyWinnersは読めず',e)
print('照合した実在の名前の数',len(real),'（重賞',nrace,'本）')
hit=[(o[0],o[1],sorted(real[norm(o[1])])) for o in out if norm(o[1]) in real]
print('実在の名前との一致',len(hit),hit)
# 外国の騎手は頭文字を除いたカタカナでも照合
kat={re.sub(r'^[A-Z]\.','',k) for k in real}
print('外国の騎手のカタカナの一致',[o[1] for o in out if o[0] in FOREIGN and o[3] in kat])
# 架空の騎手の名前の作り方（姓40×名40）
hn=open(ROOT+'/src/data/humanNames.js',encoding='utf-8').read()
fam=re.findall(r'"([^"]+)"',hn.split('FAMILY_NAMES')[1].split(']')[0]); giv=re.findall(r'"([^"]+)"',hn.split('GIVEN_NAMES')[2 if hn.count('GIVEN_NAMES')>2 else 1].split(']')[0])
giv=re.findall(r'"([^"]+)"',hn[hn.index('export const GIVEN_NAMES'):].split(']')[0]); fam=re.findall(r'"([^"]+)"',hn[hn.index('export const FAMILY_NAMES'):].split(']')[0])
combo={a+b for a in fam for b in giv}
print('架空の名前の語彙',len(fam),len(giv),'／作れる名前との一致',[o[1] for o in out if o[1] in combo])
print('（参考）架空の姓と同じ姓',sorted({o[3] for o in out if o[3] in fam}),'／架空の名と同じ名',sorted({o[4] for o in out if o[4] in giv}))
# 一覧の中の重複
for i,lab in((1,'名前'),(2,'読み')):
    c=Counter(o[i] for o in out); print('一覧の中の'+lab+'の重複',[(k,v) for k,v in c.items() if v>1])
# 実名と同じまま残っていないか
same_mei=[(o[0],o[1]) for o in out if o[0] not in FOREIGN and o[0].endswith(o[4]) and len(o[0])-len(o[4])==len(per[o[0]][0])]
print('名が実名と同じまま',same_mei)
print('姓が実名と同じまま',[(o[0],o[1]) for o in out if o[0] not in FOREIGN and per[o[0]][0]==o[3]])
rs_all={per[o[0]][0] for o in out if o[0] in per}
print('もじった姓が対象の実在の姓と同じ',sorted({o[3] for o in out if o[3] in rs_all}))
realmei={o[0][len(per[o[0]][0]):] for o in out if o[0] in per}
print('もじった名が対象の誰かの実名の名と同じ',sorted({(o[1]) for o in out if o[4] in realmei}))
# 同じ姓は同じ替え方か
print('使った姓',len({o[3] for o in out}),'／同じもじった姓に2つの実在の姓',[(k,v) for k,v in Counter(s[0] for s in sur.values()).items() if v>1])

# 読みが実名とまったく同じ人がいないか（real_yomi.txt＝姓の読みが実名と同じ人の、実名の名の読み。作成者の知識）
ry={}
for l in open(HERE+'/real_yomi.txt',encoding='utf-8'):
    a=l.strip().split('|')
    if len(a)==2: ry[a[0]]=a[1]
SAME=set('岳,丘辺,川地,芝田,富士田,安堂,児島,益沢,五藤,輪田,御幸,富士岡,田鍋,佐東,志摩田,良田,但馬,須賀原,加東,枝,良永,元田,伊東,窪,加陽,志水,土居,芝山,円山,段野,芝崎,森保,木東,潮村,河洲,笹木,竹田,西東,菅井,丘富,丘,尾野,河嶋,芽野,良沢,蓬莱,高蔵,良岡,稲辺,鶴,益井,野本,佐久田,良家,益田,大窪,今丘,稲場,洲崎,富士本,須賀野,古河,日鷹,一丸,珠谷,平芽,須賀谷,富士原,槙田,鷹山,赤城,幾野,富士掛,永丘,富士井,武東,楠木'.split(','))
ss=[o for o in out if o[3] in SAME]
print('姓の読みが実名と同じ人',len(ss),'／そのうち実名の名の読みが書いてない人',[o[0] for o in ss if o[0] not in ry])
print('姓と名を合わせた読みが実名と同じ人',[(o[0],o[1],o[2]) for o in ss if ry.get(o[0])==o[2].split(' ')[1]])
print('（参考）姓の読みが実名と違うもじった姓',len({o[3] for o in out if o[3] not in SAME and o[0] not in FOREIGN}))
