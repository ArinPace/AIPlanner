#!/usr/bin/env python3
"""Share provider DOM scripts between the iOS and native Mac hosts."""
import json,re,sys
from pathlib import Path
root=Path(__file__).resolve().parents[1]
source=(root/'ios/AIPlanner/PlannerWebView.swift').read_text()
scripts={}
for name in ['composerReader','liveChatScript','mcpSetupScript','mirrorScript','modelMenuScript','deletionObserver','regularChatScript']:
    match=re.search(r'(?:let|var) '+name+r'(?:: String|:String)?(?:\s*\{)?\s*(?:=\s*)?#"""\n(.*?)\n"""#',source,re.S)
    if not match: raise SystemExit('Missing shared script: '+name)
    scripts[name]=match.group(1)
Path(sys.argv[1]).write_text(json.dumps(scripts))
