"""Curated electronic recordings, not generated patches. Requires authenticated gh.
Pinned commits and SHA256 per file are stored in electronic.json; reruns verify existing files.
Pitch roots are measured in preparation and stored in electronic-roots.json (not inferred from file numbers).
"""
import base64, concurrent.futures, hashlib, json, pathlib, subprocess, urllib.parse
ROOT=pathlib.Path('www')
PUBLIC='publicsamples/Misc-Synth-Samples'
LIBRE='TheSmallTeaBoi/the-libre-sample-pack'
def api(path):return json.loads(subprocess.check_output(['gh','api',path]))
versions={'publicsamples/Misc-Synth-Samples': '1710d7ae25ac79371cea186028952c368b1779b7', 'TheSmallTeaBoi/the-libre-sample-pack': '23c02341707128162fc875e622f41b6af921fed3'}
def get(repo,path):
    data=api('repos/'+repo+'/contents/'+urllib.parse.quote(path,safe='/')+'?ref='+versions[repo])
    if not data.get('content'):data=api(data['git_url'].split('api.github.com/')[-1])
    return base64.b64decode(data['content'])
manifest_path=ROOT/'samples/electronic.json'
previous={i['id']:i for i in json.loads(manifest_path.read_text())} if manifest_path.exists() else {}
entries=[]
def add(repo,path,id,name,cat,author,pitched=True):
    entries.append(dict(id=id,name=name,cat=cat,file='recordings/electronic/'+id+pathlib.Path(path).suffix,root=60,pitched=pitched,oneShot=not pitched,source='https://github.com/'+repo,original=path,revision=versions[repo],license='Public domain / Unlicense' if repo==PUBLIC else 'CC0 1.0',author=author))
for folder,id,name,cat in [
('BeepMaster1','hw_beep','Beep Master','Лиды'),('BigStack','hw_stack','Big Stack / унисон','Лиды'),
('ClusterStrings','hw_cluster','Cluster Strings','Пэды'),('ConcertmateMG1mg1_pad1','hw_mgpad','MG-1 / мягкий пэд','Пэды'),
('ConcertmateMG1mg1bppad','hw_bandpad','MG-1 / полосовой пэд','Пэды'),('SCIProphet2000TunedPercussion','hw_prophet','Prophet / tuned percussion','Плаки'),
('ConcertmateMG1sawbasswobble','hw_sawbass','MG-1 / saw bass','Синт-басы'),('JP4K3Combo','hw_jp','JP / широкий слой','Пэды'),
('MC202bass','hw_mc202','MC-202 / бас','Синт-басы'),('MicroWaveXTNoise1','hw_xtnoise','Microwave XT / шум','Шумы и FX'),
('Microwavextwithfilter','hw_xt','Microwave XT / фильтр','Лиды'),('syncinyourpants_01','hw_sync','Sync / жёсткий лид','Лиды')]:
 add(PUBLIC,'mp3/'+folder+('/file1.mp3' if folder=='MC202bass' else '/file13.mp3'),id,name,cat,'Public Samples',cat!='Шумы и FX')
for file,id,name,cat in [
('distort c','lp_distort','Distort / текстура','Синт-басы'),('scream c','lp_scream','Scream / крик','Лиды'),
('sitar a#','lp_sitar','Sitar / щипок','Плаки'),('synth a','lp_synth_a','Glass / короткий','Плаки'),
('synth c 2','lp_synth_c2','Digital / удар','Лиды'),('synth f','lp_synth_f','Pulse / короткий','Плаки'),
('vocal synth a','lp_vox_a','Vocal synth / A','Вокальные'),('vocal synth d','lp_vox_d','Vocal synth / эффект','Вокальные')]:
 add(LIBRE,'synths/one shots/'+file+' @TeaBoi.wav',id,name,cat,'TeaBoi', id=='lp_vox_a')
for folder,files,cat in [
('kicks',['Deep Kick 6','couch kick 1','trap kick 1','trap kick 9'],'Электроударные'),
('snares',['snare 1','snare 12','snare 18','snare 32'],'Электроударные'),
('hi hats',['ch 1','ch 4','ch 8','Open Hat 1'],'Электроударные'),
('perc',['perc 1','perc 5','perc 8','perc 13'],'Перкуссия'),
('claps',['trap clap 1','trap clap 2','trap clap 3','trap clap 4'],'Электроударные')]:
 for i,name in enumerate(files):add(LIBRE,'drums/one shot/'+folder+'/'+name+' @TeaBoi.wav','lp_'+folder.replace(' ','')+str(i),name,cat,'TeaBoi',False)
for path,id,name,author in [
('fx/others/Laser @Klassic.wav','lp_laser','Laser','Klassic'),
('fx/others/Half-Dvd-Wobble@Pixus.wav','lp_dvd','DVD / wobble','Pixus'),
('fx/others/TV On and Cassette Loading @Klassic.wav','lp_tape','TV / кассета','Klassic'),
('fx/downlifters/impact 5 @TeaBoi.wav','lp_impact','Impact / удар','TeaBoi')]:add(LIBRE,path,id,name,'Шумы и FX',author,False)
def download(item):
 repo=item['source'].split('github.com/')[1];out=ROOT/item['file'];out.parent.mkdir(parents=True,exist_ok=True)
 old=previous.get(item['id'])
 if not out.exists() or (old and (old['original']!=item['original'] or old['revision']!=item['revision'])):out.write_bytes(get(repo,item['original']))
 item['sha256']=hashlib.sha256(out.read_bytes()).hexdigest()
 if old and old['original']==item['original'] and old['revision']==item['revision']:
  assert old['sha256']==item['sha256'],f'Corrupt recording: {out}'
 return item
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:entries=list(pool.map(download,entries))
rootsfile=ROOT/'samples/electronic-roots.json'
if rootsfile.exists():
 roots=json.loads(rootsfile.read_text())
 for item in entries:
  if item['id'] in roots:item['root']=roots[item['id']]
  else:item['root']=60
(ROOT/'samples/electronic.json').write_text(json.dumps(entries,ensure_ascii=False,indent=2)+'\n')
for repo,path,out in [(PUBLIC,'LICENSE','publicsamples-LICENSE.txt'),(PUBLIC,'README.md','publicsamples-README.md'),(LIBRE,'README.md','libre-README.md')]:
 (ROOT/'licenses'/out).write_bytes(get(repo,path))
assert len({i['sha256'] for i in entries})==len(entries),'Duplicate audio rejected'
print('Added',len(entries),'distinct source samples;',sum((ROOT/x['file']).stat().st_size for x in entries),'bytes')
