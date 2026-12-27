"""Application boundary for projects. No HTTP or SQLite dependencies."""
import json
import re
import unicodedata

ID = re.compile('[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}')
KEY = re.compile('[A-Za-z0-9][A-Za-z0-9._-]{0,127}')


class Fault(Exception):
    def __init__(self, status, code):
        self.status, self.code = status, code
        super().__init__(code)


def encode(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(',', ':'), sort_keys=True).encode()


def valid_name(value):
    return (isinstance(value, str) and 1 <= len(value) <= 100
            and not any(c in '/\\' or unicodedata.category(c) in ('Cc', 'Cs', 'Zp', 'Zl')
                        for c in value)
            and any(not c.isspace() and unicodedata.category(c) != 'Cf' for c in value))


def blank(project_id, name):
    return dict(schema='zestengine.project', schemaVersion=1, projectId=project_id,
                revision=1, name=name, content=dict(description="", score=dict(schema="studio.score/1",nodes=[])), assetRefs=[])
