import json,sys,os,subprocess
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from fit import lsq
C=json.load(open('tools/calib.json')); S=json.load(open('simp.json')); R=json.load(open('raw_digit.json'))
os.makedirs('overlay',exist_ok=True)
for k,c in C.items():
    ax,bx=lsq(c['x']); ay,by=lsq(c['y'])
    # goal raw offset
    off=S[k]['h_goal_raw']
    pts=[((r-bx)/ax*2,((h+off)-by)/ay*2) for r,h in S[k]['pts']]
    poly=' '.join(f'{x:.1f},{y:.1f}' for x,y in pts)
    circ=[]
    for x,y in pts: circ+=['-draw',f'circle {x:.1f},{y:.1f} {x+2.5:.1f},{y:.1f}']
    src=[f for f in os.listdir('png') if f.startswith(k.split('_')[0]) and f.endswith(k.split('_',1)[1]+'.png')][0]
    subprocess.run(['convert','png/'+src,'-fill','none','-stroke','red','-strokewidth','1.5','-draw','polyline '+poly,'-fill','blue','-stroke','none']+circ+['overlay/'+k+'.png'],check=True)
print('ok')
