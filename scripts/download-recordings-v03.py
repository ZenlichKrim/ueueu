"""Download licensed human-recorded samples via GitHub's API. Requires gh; no tokens in files."""
import base64, concurrent.futures, json, pathlib, subprocess
ROOT=pathlib.Path('www')
def get(repo,path):
    return json.loads(subprocess.check_output(['gh','api',f'repos/{repo}/contents/{path}']))
def save(repo,path,out):
    if out.exists(): return
    data=get(repo,path)
    if not data.get('content'):
        data=json.loads(subprocess.check_output(['gh','api',data['git_url']]))
    out.parent.mkdir(exist_ok=True,parents=True)
    out.write_bytes(base64.b64decode(data['content']))
# Additional multisamples, same library/license as the existing recordings.
manifest=json.loads((ROOT/'samples/manifest.json').read_text())
sets={'contrabass':['C2','E3','B3'],'french-horn':['C2','C4','D5'],'guitar-electric':['C3','C4','C5'],'guitar-nylon':['Cs3','Cs4','Cs5'],'harmonium':['C2','C3','C4'],'trombone':['C3','C4','F3'],'tuba':['F1','F2','F3']}
jobs=[]
for inst,notes in sets.items():
    for note in notes:jobs.append(('nbrosowsky/tonejs-instruments',f'samples/{inst}/{note}.mp3',ROOT/f'samples/{inst}/{note}.mp3'))
manifest.update(sets)
extras=[]
def extra(repo,path,id,name,cat,license):
    file='recordings/'+id+pathlib.Path(path).suffix
    jobs.append((repo,path,ROOT/file))
    extras.append(dict(id=id,name=name,cat=cat,file=file,root=60,oneShot=True,source=f'https://github.com/{repo}',original=path,license=license))
repo='sfzinstruments/virtuosity_drums'
for path,id,name in [
('mid/kick/mid_kick_snoff_vl4_rr1.flac','rec_kick','Бочка / Austin'),
('mid/snare/mid_snare_center_vl12.flac','rec_snare','Малый / центр'),
('mid/snare/mid_snare_center_vl6.flac','rec_snare_soft','Малый / тихий'),
('mid/hh/mid_hh_closed_vl4_rr1.flac','rec_hat','Хэт / закрытый'),
('mid/hh/mid_hh_open_vl4_rr1.flac','rec_hat_open','Хэт / открытый'),
('mid/htom/mid_htom_center_vl10.flac','rec_tom_high','Том / высокий'),
('mid/ltom/mid_ltom_center_vl10.flac','rec_tom_low','Том / напольный'),
('mid/ride/mid_ride_ride_vl3_rr1.flac','rec_ride','Райд / край'),
('mid/ride/mid_ride_bell_vl3_rr1.flac','rec_ride_bell','Райд / купол'),
('mid/crash/mid_crash_crash_vl3_rr1.flac','rec_crash','Крэш'),
('perc/close/shaker/LShaker_Shake1D_rr1_Close.wav','rec_shaker','Шейкер'),
('perc/close/cowbell/Cowbell1_Normal_v1_rr1_Close.wav','rec_cowbell','Ковбелл')]:extra(repo,'Samples/'+path,id,name,'Ударные','CC0 1.0')
# OLPC Berklee Sound Library: field/foley recordings, not procedural substitutes.
for file,id,name,cat in [
('Bang_Tin_1','rec_tin','Удар по жести','Механика'),('Metal_on_the_ground_1','rec_metal','Падение металла','Механика'),
('allen_wrench_1','rec_wrench','Гаечный ключ','Механика'),('aluminumhit1','rec_aluminium','Удар по алюминию','Механика'),
('chain_drop_1','rec_chain','Падение цепи','Механика'),('barel_hit1','rec_barrel','Удар по бочке','Механика'),
('drill_short_1','rec_drill','Дрель','Механика'),('aircompressor','rec_compressor','Компрессор','Атмосферы'),
('ambient_rain','rec_rain','Дождь','Атмосферы'),('boat_engine1','rec_engine','Лодочный двигатель','Атмосферы'),
('bowedGlass_1','rec_glass','Стекло / смычок','Текстуры'),('bowed_cymbal_1','rec_bowed_cymbal','Тарелка / смычок','Текстуры')]:extra('Tonejs/audio','berklee/'+file+'.mp3',id,name,cat,'CC BY 3.0')
for repo,path,out in [
('sfzinstruments/virtuosity_drums','LICENSE',ROOT/'licenses/virtuosity-CC0.txt'),
('sfzinstruments/virtuosity_drums','README.md',ROOT/'licenses/virtuosity-README.md'),
('Tonejs/audio','berklee/README.md',ROOT/'licenses/berklee-README.md')]:jobs.append((repo,path,out))
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
    list(pool.map(lambda args:save(*args),jobs))
(ROOT/'samples/manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n')
(ROOT/'samples/recordings.json').write_text(json.dumps(extras,ensure_ascii=False,indent=2)+'\n')
print(f'{sum(map(len,manifest.values()))} melodic multisamples + {len(extras)} recorded hits/textures')
