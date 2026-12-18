import json,bisect,sys,os
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from fit import lsq
S=json.load(open('simp.json')); T=json.load(open('ticks.json')); L=json.load(open('layouts.json')); C=json.load(open('tools/calib.json'))
BASE='https://www.jra.go.jp/facilities/race/{v}/course/'
MAP={ # image key -> (layout key, venue, surface, loop, image file, direction, jra table 高低差, table straight)
 'sapporo_shiba':('sapporo:turf:main','sapporo','turf','main','pic_course_shiba.gif','right',0.7,266.1),
 'sapporo_durt':('sapporo:dirt:main','sapporo','dirt','main','pic_course_durt.gif','right',0.9,264.3),
 'hakodate_shiba':('hakodate:turf:main','hakodate','turf','main','pic_course_shiba.gif','right',3.5,262.1),
 'hakodate_durt':('hakodate:dirt:main','hakodate','dirt','main','pic_course_durt.gif','right',3.5,260.3),
 'fukushima_shiba':('fukushima:turf:main','fukushima','turf','main','pic_course_shiba.gif','right',1.9,292.0),
 'fukushima_durt':('fukushima:dirt:main','fukushima','dirt','main','pic_course_durt.gif','right',2.1,295.7),
 'niigata_shiba_in':('niigata:turf:inner','niigata','turf','inner','pic_course_shiba_in.gif','left',0.8,358.7),
 'niigata_shiba_out':('niigata:turf:outer','niigata','turf','outer','pic_course_shiba_out.gif','left',2.2,658.7),
 'niigata_shiba_straight':('niigata:turf:straight','niigata','turf','straight','pic_course_shiba_straight.gif','straight',None,1000),
 'niigata_durt':('niigata:dirt:main','niigata','dirt','main','pic_course_durt.gif','left',0.6,353.9),
 'tokyo_turf':('tokyo:turf:main','tokyo','turf','main','pic_course_turf.gif','left',2.7,525.9),
 'tokyo_durt':('tokyo:dirt:main','tokyo','dirt','main','pic_course_durt.gif','left',2.5,501.6),
 'nakayama_turf':('nakayama:turf:inner','nakayama','turf','inner','pic_course_turf.gif','right',5.3,310),
 'nakayama_turf2':('nakayama:turf:outer','nakayama','turf','outer','pic_course_turf2.gif','right',5.3,310),
 'nakayama_durt':('nakayama:dirt:main','nakayama','dirt','main','pic_course_durt.gif','right',4.5,308),
 'chukyo_shiba':('chukyo:turf:main','chukyo','turf','main','pic_course_shiba.gif','left',3.5,412.5),
 'chukyo_durt':('chukyo:dirt:main','chukyo','dirt','main','pic_course_durt.gif','left',3.4,410.7),
 'kyoto_shiba_in':('kyoto:turf:inner','kyoto','turf','inner','pic_course_shiba_in.gif','right',3.1,328.4),
 'kyoto_shiba_out':('kyoto:turf:outer','kyoto','turf','outer','pic_course_shiba_out.gif','right',4.3,403.7),
 'kyoto_durt':('kyoto:dirt:main','kyoto','dirt','main','pic_course_durt.gif','right',3.0,329.1),
 'hanshin_turf':('hanshin:turf:inner','hanshin','turf','inner','pic_course_turf.gif','right',1.9,356.5),
 'hanshin_turf2':('hanshin:turf:outer','hanshin','turf','outer','pic_course_turf2.gif','right',2.4,473.6),
 'hanshin_durt':('hanshin:dirt:main','hanshin','dirt','main','pic_course_durt.gif','right',1.6,352.7),
 'kokura_shiba':('kokura:turf:main','kokura','turf','main','pic_course_shiba.gif','right',3.0,293),
 'kokura_durt':('kokura:dirt:main','kokura','dirt','main','pic_course_durt.gif','right',2.9,291.3),
}
J1='J1（JRAコース紹介本文）'
# text checks: (label, source, expected, kind, args)
#  kind 'diff': h(toGoal=b)-h(toGoal=a)   kind 'ext': (window_from, window_to, 'max'/'min') -> rise from ext1 to ext2 ; 'argmax'/'argmin' window -> location
CHECKS={
 'tokyo_turf':[
  ('直線の上り坂 残り460m→300m 高低差2m',J1+'・J4ダービー/安田記念「全長160m・高低差2m」','+2.0','diff',(460,300)),
  ('1コーナー〜向正面半ばの下り 高低差1.9m',J1,'-1.9','ext',((1850,2083.1,'max'),(1240,1340,'min'))),
  ('3コーナー手前の上り 高低差1.5m',J1,'+1.5','ext',((1240,1340,'min'),(1120,1215,'max'))),
  ('残り880m付近から直線まで「ほぼ平坦」',"J6アルゼンチン共和国杯（race/101）",'≈0','diff',(880,526)),
 ],
 'tokyo_durt':[
  ('直線の上り坂 高低差2.4m',J1+'・J4フェブラリーS','+2.4','ext',((400,600,'min'),(150,300,'max'))),
  ('上り切ってからゴールまで平坦約220m','J4フェブラリーS・J6武蔵野S（race/103）','220','argmax',(150,320)),
 ],
 'nakayama_turf':[
  ('急坂 残り180m→70m 高低差2.2m',J1+'・J4皐月賞/有馬記念','+2.2','diff',(180,70)),
  ('最高点は2コーナー手前（2コーナー入口の位置と比べる）',J1,'2C入口','argmax_end',(1250,1667)),
 ],
 'nakayama_turf2':[
  ('急坂 残り180m→70m 高低差2.2m',J1,'+2.2','diff',(180,70)),
  ('スタートから下りが続く（芝1200m＝残り1200m地点から）','J4スプリンターズS','下り','diff',(1200,600)),
 ],
 'nakayama_durt':[('ゴール前の急坂（芝と同様の高低差＝2.2m。位置は書かれていない）',J1,'+2.2','ext',((150,260,'min'),(0,40,'max')))],
 'chukyo_shiba':[
  ('直線に入ってすぐの上り 高低差約2m',J1+'・J4高松宮記念','+2.0','ext',((300,412,'min'),(180,280,'max'))),
  ('上り切ってからゴールまで200m余り',J1,'200余','argmax',(180,300)),
  ('最高点は向正面の半ば',J1,'向正面の半ば','argmax',(700,1500)),
 ],
 'chukyo_durt':[
  ('上り切ったあとゴールまで約220m','J4チャンピオンズC','220','top_of_climb',(150,400)),
  ('2コーナーから向正面半ばまで緩やかな上り→直線入口まで下り（最高点の位置）','J4チャンピオンズC','向正面の半ば','argmax',(700,1500)),
 ],
 'kyoto_shiba_out':[
  ('向正面半ばから3コーナーの上り 高低差3.9m','J4マイルCS・J6デイリー杯（race/104）','+3.9','ext',((1150,1300,'min'),(780,900,'max'))),
  ('残り820m付近から急な下り','J4マイルCS','820','argmax',(700,1000)),
 ],
 'kyoto_shiba_in':[
  ('残り760m付近から一気に下る','J4秋華賞・J6京都2歳S（race/107）','760','argmax_last',(700,1000)),
  ('芝1200m（発走＝残り1200m）：100mほど平坦のあと高低差2.7mの上り','J6京阪杯（race/108）','+2.7','ext',((1050,1200,'min'),(700,1000,'max'))),
 ],
 'hanshin_turf':[
  ('ゴール前の急坂 高低差1.8m',J1+'・J4大阪杯','+1.8','ext',((150,260,'min'),(40,120,'max'))),
  ('残り190m付近から約120mの間に1.8m上がる','J4宝塚記念','190','argmin',(100,300)),
  ('残り800mから下り始める（図の折れ点の位置）',J1,'800','vertex',(600,1000)),
 ],
 'hanshin_turf2':[
  ('ゴール前の急坂 高低差1.8m',J1+'・J4桜花賞/阪神JF','+1.8','ext',((150,260,'min'),(40,120,'max'))),
  ('残り600m付近から下り始める（図の折れ点の位置）',J1+'・J4桜花賞','600','vertex',(450,750)),
 ],
 'hanshin_durt':[
  ('残り200m地点の上り坂 高低差1.6m',J1,'+1.6','ext',((150,260,'min'),(40,120,'max'))),
  ('残り900m地点から下り始める（図の折れ点の位置）',J1,'900','vertex',(700,1200)),
 ],
 'fukushima_shiba':[
  ('ゴール〜2コーナー 下り 高低差1.7m',J1,'-1.7','ext',((1500,1600,'max'),(1150,1400,'min'))),
  ('向正面の上り 高低差1.3m（図の上りの区間の両端の折れ点で測る）',J1,'+1.3','ext',((1000,1060,'min'),(900,960,'max'))),
  ('残り170m→50m 上り 高低差1.2m',J1,'+1.2','diff',(170,50)),
 ],
 'kokura_shiba':[('2コーナー付近が勾配の頂点',"J5小倉牝馬S（thisweek/2026/0124_1）",'2コーナー','argmax',(900,1615))],
 'kokura_durt':[('残り400m地点から直線にかけて緩い上り 高低差0.6m',J1,'+0.6','ext',((300,500,'min'),(0,10,'max')))],
 'hakodate_shiba':[('ゴール〜2コーナー下り・〜4コーナー上り（3〜4コーナーが小高い丘）：最低点と最高点の位置',J1,'最低点=2C・最高点=3〜4C','minmaxloc',None)],
 'hakodate_durt':[('芝と同じ（Wikipedia：2〜3コーナーで3.5m）',J1,'最低点=2C・最高点=3〜4C','minmaxloc',None)],
 'niigata_shiba_out':[('3・4コーナーの下り 高低差1.6mほど',J1,'-1.6','ext',((950,1150,'max'),(700,800,'min')))],
 'niigata_shiba_straight':[('スタートから200mまで1mほどの上り','W新（Wikipedia 新潟競馬場）','+1','diff',(1000,800))],
 'sapporo_shiba':[('ほぼ平坦',J1,'—','none',None)],
}
def mk_interp(pts):
    xs=[p[0] for p in pts]
    def f(x):
        j=max(1,min(len(xs)-1,bisect.bisect_left(xs,x)))
        (a,b),(c,d)=pts[j-1],pts[j]
        return b+(d-b)*(x-a)/(c-a) if c!=a else b
    return f
def sect_from_ticks(t,lap):
    inner=[v for v in t if 10<v<lap-10]
    inner=sorted(inner)
    if len(inner)==7: inner=inner[:-1]
    return inner if len(inner)==6 else None
out={'meta':{
  'coord':'toGoal＝ゴールまでの距離(m)。fromGoal＝ゴール板を0として進行方向へ測った距離(m)（src/data/raceCourseShapes.jsの1周の座標と同じ向き：ゴール→F→1・2コーナー→向正面→3・4コーナー→直線→ゴール）。fromGoal = lap − toGoal。',
  'height':'ゴール板の高さを0とした高さ(m)。プラスが高い。',
  'source':'JRAコース紹介の高低断面図（画像）を画素から読み取った値（絵から読んだ）。Aコース（最内柵）の図。',
  'generated':'2026-12-01'},'courses':{}}
rows=[]
for k,(lk,v,surf,loop,img,dirn,tab,strt) in MAP.items():
    s=S[k]; lap=s['lap']; pts=[(r,h) for r,h in s['pts']]
    f=mk_interp(pts)
    hs=[h for _,h in s['dense']]
    rng=max(hs)-min(hs)
    # cumulative climb along running direction (toGoal decreasing)
    seq=sorted(pts,key=lambda q:-q[0])
    up=sum(max(0,b[1]-a[1]) for a,b in zip(seq,seq[1:])); dn=sum(max(0,a[1]-b[1]) for a,b in zip(seq,seq[1:]))
    ax=abs(lsq(C[k]['x'])[0])
    rec={'venue':v,'surface':surf,'loop':loop,'turn':dirn,'lap':lap,
         'image':BASE.format(v=v)+'img/'+img,'page':BASE.format(v=v)+'index.html',
         'toGoal':[[round(r,0),round(h,2)] for r,h in sorted(pts)],
         'precision':{'pos_m_per_px':round(ax,2),'pos_fit_resid_m':None,'h_m_per_px':s['m_per_px_y'],'polyline_dev_p95':s['dev_p95'],'polyline_dev_max':s['dev_max']},
         'range':{'image':round(rng,2),'image_polyline':round(max(h for _,h in pts)-min(h for _,h in pts),2),'jra_table':tab,'diff':(round(rng-tab,2) if tab is not None else None)},
         'climb_per_lap':round(up,2),'descent_per_lap':round(dn,2)}
    if loop!='straight':
        rec['fromGoal']=[[round(lap-r,0),round(h,2)] for r,h in sorted(pts,key=lambda q:-q[0])]
    else:
        rec['fromStart']=[[round(lap-r,0),round(h,2)] for r,h in sorted(pts,key=lambda q:-q[0])]
    # edge error
    ex=[(p,val) for p,val in C[k]['edge']]
    a,b=lsq(C[k]['x'])
    rec['precision']['pos_fit_resid_m']=round(max(abs(a*p+b-val) for p,val in C[k]['x']),1)
    rec['precision']['edge_err_m']=[round(a*p+b-val,1) for p,val in ex]
    # sections from image ticks
    t=T.get(k,{}).get('ticks_rem',[])
    sec=sect_from_ticks(t,lap) if loop!='straight' else None
    if sec:
        S_end,c34m,c3s,bs,c12m,c1s=sec
        img_sec={'F':round(lap-c1s,1),'C1':round(c1s-c12m,1),'C2':round(c12m-bs,1),'B':round(bs-c3s,1),'C3':round(c3s-c34m,1),'C4':round(c34m-S_end,1),'S':round(S_end,1)}
        rec['sections_image']={'note':'図の下の区間の矢印（直線・1〜4コーナー・向正面）の区切りを読んだ値（絵から読んだ）。fromGoalでの長さ(m)。',**img_sec,
            'boundaries_fromGoal':{'1C入口':round(lap-c1s,0),'1C/2C':round(lap-c12m,0),'2C出口':round(lap-bs,0),'3C入口':round(lap-c3s,0),'3C/4C':round(lap-c34m,0),'4C出口(直線入口)':round(lap-S_end,0)}}
        if lk in L:
            Ly=L[lk]
            rec['sections_raceCourseShapes']={'F':Ly['F'],'C12':Ly['C12'],'B':Ly['B'],'C34':Ly['C34'],'S':Ly['S'],'provisional':Ly['provisional'],
               'image_minus_shapes':{'F':round(img_sec['F']-Ly['F'],1),'C12':round(img_sec['C1']+img_sec['C2']-Ly['C12'],1),'B':round(img_sec['B']-Ly['B'],1),'C34':round(img_sec['C3']+img_sec['C4']-Ly['C34'],1),'S':round(img_sec['S']-Ly['S'],1)}}
    # checks
    res=[]
    for lab,src,exp,kind,args in CHECKS.get(k,[]):
        val=None;loc=None
        if kind=='diff':
            val=round(f(args[1])-f(args[0]),2)
        elif kind=='ext':
            (a1,b1,m1),(a2,b2,m2)=args
            d=[q for q in s['dense']]
            w1=[q for q in d if a1<=q[0]<=b1]; w2=[q for q in d if a2<=q[0]<=b2]
            e1=(max if m1=='max' else min)(w1,key=lambda q:q[1]); e2=(max if m2=='max' else min)(w2,key=lambda q:q[1])
            val=round(e2[1]-e1[1],2); loc=[round(e1[0]),round(e2[0])]
        elif kind in('argmax','argmin','argmax_end','argmax_last'):
            w=[q for q in pts if args[0]<=q[0]<=args[1]]
            if kind=='argmin': e=min(w,key=lambda q:q[1]); loc=round(e[0])
            else:
                mx=max(q[1] for q in w); cand=[q for q in w if q[1]>=mx-0.05]
                if kind=='argmax_last': loc=round(min(q[0] for q in cand))
                elif kind=='argmax_end': loc=[round(min(q[0] for q in cand)),round(max(q[0] for q in cand))]
                else: loc=[round(min(q[0] for q in cand)),round(max(q[0] for q in cand))] if len(cand)>1 else round(cand[0][0])
        elif kind=='top_of_climb':
            # first vertex after steepest climb segment going forward
            seg=[(pts[i],pts[i+1]) for i in range(len(pts)-1) if args[0]<=pts[i][0]<=args[1]]
            best=max(seg,key=lambda ab:(ab[1][1]-ab[0][1])/(ab[1][0]-ab[0][0]) if ab[1][0]!=ab[0][0] else 0)
            # in toGoal increasing order, climb (toward goal) means h decreasing with toGoal
            best=min(seg,key=lambda ab:(ab[1][1]-ab[0][1])/(ab[1][0]-ab[0][0]))
            loc=round(best[0][0])
        elif kind=='vertex':
            loc=[round(q[0]) for q in pts if args[0]<=q[0]<=args[1]]
        elif kind=='minmaxloc':
            e1=min(pts,key=lambda q:q[1]); e2=max(pts,key=lambda q:q[1]); loc={'最低点toGoal':round(e1[0]),'最高点toGoal':round(e2[0])}
        res.append({'fact':lab,'source':src,'expected':exp,'image_value':val,'image_location_toGoal':loc})
    rec['text_checks']=res
    out['courses'][lk]=rec
    for r,h in sorted(pts):
        fg=f"{lap-r:.0f}" if loop!='straight' else ''
        fs=f"{lap-r:.0f}" if loop=='straight' else ''
        rows.append(f"{lk},{v},{surf},{loop},{lap},{r:.0f},{fg},{fs},{h:.2f}")
json.dump(out,open('elevation.json','w'),ensure_ascii=False,indent=1)
open('elevation.csv','w').write('key,venue,surface,loop,lap,toGoal,fromGoal,fromStart,height\n'+'\n'.join(rows)+'\n')
for lk,r in out['courses'].items():
    print(lk, r['range'], r.get('sections_raceCourseShapes',{}).get('image_minus_shapes'))
    for c in r['text_checks']: print('   ',c['fact'][:30],'exp',c['expected'],'img',c['image_value'],c['image_location_toGoal'])
