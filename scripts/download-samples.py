import subprocess,json,base64,pathlib,concurrent.futures
root=pathlib.Path('www')
source='nbrosowsky/tonejs-instruments'
def get(path):
 return json.loads(subprocess.check_output(['gh','api',f'repos/{source}/contents/{path}']))
for name in ['LICENSE.md','sample-source-info.txt']:
 data=get(name); (root/'licenses'/name).write_bytes(base64.b64decode(data['content']))
sets={'piano':['C3','C4','C5','C6'],'violin':['C4','C5','C6'],'cello':['C2','C3','C4'],'guitar-acoustic':['C3','C4','C5'],'harp':['C3','D4','C5'],'flute':['C4','C5','C6'],'clarinet':['D3','D4','D5'],'trumpet':['C4','F4','D5'],'bassoon':['C3','C4','C5'],'bass-electric':['E2','E3','E4'],'organ':['C3','C4','C5'],'xylophone':['G4','C5','C6'],'saxophone':['C3' if False else 'Cs3','C4','C5']}
def download(pair):
 inst,note=pair
 data=get(f'samples/{inst}/{note}.mp3')
 folder=root/'samples'/inst;folder.mkdir(exist_ok=True)
 (folder/f'{note}.mp3').write_bytes(base64.b64decode(data['content']))
with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:list(pool.map(download,[(i,n) for i,ns in sets.items() for n in ns]))
(root/'samples'/'manifest.json').write_text(json.dumps(sets,indent=2)+'\n')
print('Downloaded',sum(map(len,sets.values())),'recorded samples')
