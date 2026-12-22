import json,sys,os,subprocess
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from fit import lsq
C=json.load(open('tools/calib.json')); E=json.load(open('elevation.json'))['courses']
K={'sapporo:turf:main':'sapporo_shiba','sapporo:dirt:main':'sapporo_durt','hakodate:turf:main':'hakodate_shiba','hakodate:dirt:main':'hakodate_durt','fukushima:turf:main':'fukushima_shiba','fukushima:dirt:main':'fukushima_durt','niigata:turf:inner':'niigata_shiba_in','niigata:turf:outer':'niigata_shiba_out','niigata:turf:straight':'niigata_shiba_straight','niigata:dirt:main':'niigata_durt','tokyo:turf:main':'tokyo_turf','tokyo:dirt:main':'tokyo_durt','nakayama:turf:inner':'nakayama_turf','nakayama:turf:outer':'nakayama_turf2','nakayama:dirt:main':'nakayama_durt','chukyo:turf:main':'chukyo_shiba','chukyo:dirt:main':'chukyo_durt','kyoto:turf:inner':'kyoto_shiba_in','kyoto:turf:outer':'kyoto_shiba_out','kyoto:dirt:main':'kyoto_durt','hanshin:turf:inner':'hanshin_turf','hanshin:turf:outer':'hanshin_turf2','hanshin:dirt:main':'hanshin_durt','kokura:turf:main':'kokura_shiba','kokura:dirt:main':'kokura_durt'}
os.makedirs('verify',exist_ok=True); files=[]
for lk,k in K.items():
    c=C[k]; e=E[lk]; lap=e['lap']
    ax,bx=lsq(c['x']); ay,by=lsq(c['y'])
    arr=e.get('fromGoal') or e.get('fromStart')
    pts=[(((lap-p)-bx)/ax*2,(h-by)/ay*2) for p,h in arr]  # back to toGoal
    poly=' '.join(f'{x:.1f},{y:.1f}' for x,y in pts)
    v,rest=k.split('_',1)
    src=f'png/{v}_pic_course_{rest}.png'
    out=f'verify/{k}.png'; files.append(out)
    subprocess.run(['convert',src,'-fill','none','-stroke','magenta','-strokewidth','1.2','-draw','polyline '+poly,out],check=True)
print(len(files))
