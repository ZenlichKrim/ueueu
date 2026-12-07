"""Generate the app's simple waveform icon (no external artwork). Requires Pillow."""
from pathlib import Path
from PIL import Image,ImageDraw
root=Path('android/app/src/main/res')
def icon(size,foreground=False):
 im=Image.new('RGBA',(size,size),(0,0,0,0) if foreground else (14,15,17,255));d=ImageDraw.Draw(im)
 for j,h in enumerate([.16,.32,.5,.24,.4]):
  x=size*(.28+j*.09);y=size*(.5-h/2)
  d.rounded_rectangle((int(x),int(y),int(x+size*.055),int(y+size*h)),radius=max(1,int(size*.027)),fill=(255,145+10*j,35,255))
 return im
for p in root.glob('mipmap-*/*.png'):
 size=Image.open(p).size[0];icon(size,'foreground' in p.name).save(p)
for p in root.glob('drawable*/splash.png'):
 w,h=Image.open(p).size;im=Image.new('RGB',(w,h),(14,15,17));mark=icon(max(50,int(min(w,h)*.22)));im.paste(mark,((w-mark.width)//2,(h-mark.height)//2));im.save(p)
p=root/'values/ic_launcher_background.xml';p.write_text('<resources><color name="ic_launcher_background">#0E0F11</color></resources>\n')
