"""Build the loader's five reference frames and measured inter-frame water flow.
Run: uv run --with numpy --with pillow --with opencv-python-headless python
     scripts/generate-flow-reference.py FRAME1 FRAME2 FRAME3 FRAME4 FRAME5
The runtime needs only the committed binary; OpenCV is build-time only.
"""
from pathlib import Path
from io import BytesIO
import sys,struct
import cv2
import numpy as np
from PIL import Image

root=Path(__file__).resolve().parents[1]
assert len(sys.argv)==6,'Supply the five reference images in sequence.'
frames=[np.asarray(Image.open(path).convert('RGB').resize((768,768),Image.Resampling.LANCZOS)) for path in sys.argv[1:]]
entries=[]
for frame in frames:
 output=BytesIO();Image.fromarray(frame).save(output,'WEBP',quality=93,method=6);entries.append(output.getvalue())
# Follow observed motion at several pyramid scales. Edge-preserving refinement
# keeps neighboring water filaments coherent rather than pulling them to a center.
grays=[cv2.cvtColor(cv2.resize(frame,(512,512)),cv2.COLOR_RGB2GRAY) for frame in frames]
for index in range(4):
 for a,b in [(grays[index],grays[index+1]),(grays[index+1],grays[index])]:
  solver=cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
  solver.setFinestScale(0);solver.setGradientDescentIterations(35);solver.setVariationalRefinementIterations(8)
  flow=cv2.GaussianBlur(solver.calc(a,b,None),(0,0),2.2)
  flow=cv2.resize(flow,(192,192),interpolation=cv2.INTER_AREA)/512
  packed=np.round(np.clip((flow+1)*.5,0,1)*65535).astype(np.uint16)
  pixels=np.stack([packed[:,:,0]&255,packed[:,:,0]>>8,packed[:,:,1]&255,packed[:,:,1]>>8],axis=2).astype(np.uint8)
  output=BytesIO();Image.fromarray(pixels).save(output,'PNG');entries.append(output.getvalue())
  print('Measured flow',index,len(entries)-5,flush=True)
asset=b'FWR1'+struct.pack('<H',len(entries))+b''.join(struct.pack('<I',len(entry))+entry for entry in entries)
(root/'src/assets/flow-reference.bin').write_bytes(asset)
# The first visible poster and the first animated pose must agree.
Image.fromarray(frames[0]).resize((384,384),Image.Resampling.LANCZOS).save(root/'public/flow-loading-poster.webp','WEBP',quality=90)
Image.fromarray(frames[0]).resize((512,512),Image.Resampling.LANCZOS).save(root/'ios/AIPlanner/Assets.xcassets/FlowLoadingPoster.imageset/poster.png')
print('Reference sequence bytes:',len(asset))
