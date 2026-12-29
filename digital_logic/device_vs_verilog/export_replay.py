import sys,json,glob,os; sys.path.insert(0,'.')
from ref import *
src=[l.rstrip('\n') for l in open('vec_src.txt')]
out=[l.split() for l in open('chip_out.txt')]; nh=[l.split() for l in open('nohys_out.txt')]
chip={}
for s,o,n in zip(src,out,nh):
    if s=='P': continue
    kind,name,u=s.split('|'); chip[(name,int(u))]=(kind,int(o[0]),int(o[1]),int(o[2]),int(n[0]))
files=sorted(glob.glob(R+'dashboard-v2/runs/*.jsonl'))[1:]+[R+'evidence/drone_check_2026-12-02_2155/telemetry.txt']
sess=[]
for f in files:
    name=os.path.basename(f); fr=frames(f); rows=[]; prev=None; t=0
    for d in fr:
        c=chip.get((name,d['updated_ms']))
        gap = prev is not None and not (600<=d['updated_ms']-prev['updated_ms']<=1500 and d['uptime_ms']>=prev['uptime_ms'])
        if prev is not None: dt=(d['updated_ms']-prev['updated_ms'])/1000; t+= dt if 0<dt<30 else 1
        # t, k, devAlert, loggedConfirm, flag(0 not compared,1 sync,2 compared), chipAlert, chipState, chipConf, gapBefore, noHysAlert
        rows.append([round(t,2), q8(d['tinyml_score']), int(d['alert']), d.get('confirm',-1), 0 if not c else (1 if c[0]=='S' else 2),
                     c[1] if c else -1, c[2] if c else -1, c[3] if c else -1, int(gap), c[4] if c else -1])
        prev=d
    lab=name.replace('run-','').replace('Z.jsonl','').replace('.jsonl','')
    lab = 'drone check 2 Dec (telemetry.txt)' if lab=='telemetry.txt' else lab
    sess.append({'name':lab,'fw':fr[0].get('firmware','').replace('STEREON-2026-12-02-',''),'rows':rows})
json.dump(sess,open('replay.json','w'),separators=(',',':'))
for s in sess:
    r=s['rows']; print(s['name'],s['fw'],len(r),sum(x[4]==2 for x in r),sum(x[4]==2 and x[2] for x in r),sum(x[4]==2 and x[5]!=x[2] for x in r),sum(x[4]==2 and x[9]!=x[2] for x in r))
print(os.path.getsize('replay.json'))
