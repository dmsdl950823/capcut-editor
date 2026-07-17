#!/usr/bin/env python3
import json
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from capcut_agent.draft import repair_installed_media

root = Path.home() / "Movies/CapCut/User Data/Projects/com.lveditor.draft"
draft = root / "CapCut Agent Stage1 Jumpcut"
changed = repair_installed_media(draft)
print(json.dumps({"draft":str(draft),"localized_files":len(changed)},ensure_ascii=False,indent=2))
