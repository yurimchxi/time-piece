"""engine.py의 멘트와 표를 웹 버전이 쓰는 JSON으로 내보낸다. 멘트를 고쳤으면 make-web.bat이 자동으로 실행한다."""
import json
from pathlib import Path

import engine

names = ("CATEGORIES", "MIN_USABLE", "PLACES", "PLACE_FIT", "GOOD_FIT", "QUICK", "EASY_MINUTES", "PUZZLE_SIZE",
         "NUDGES", "UNIT_MINUTES", "TEMPLATES", "DEFAULT_TEMPLATE", "BUCKETS")
out = Path(__file__).parents[1] / "frontend" / "src" / "local" / "data.json"
out.write_text(json.dumps({n: getattr(engine, n) for n in names}, ensure_ascii=False, indent=1), encoding="utf-8")
