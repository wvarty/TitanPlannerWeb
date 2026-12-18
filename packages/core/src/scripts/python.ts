/**
 * The names a Titan Planner script uses (TP Script.cs), in Python, over one call that waits for the link host's answer.
 * `_titan_call(text)` is given by the worker. .NET itself is not here: what scripts commonly take from System is.
 */
export const PRELUDE = String.raw`
import builtins, json, sys, time, types, math, datetime as _datetime
import titan_bridge

_handlers = {}
_packet_handlers = []
_calling = False

def _decode(o):
    if '$f' in o: return float(o['$f'])
    if '$t' in o: return _datetime.datetime.fromtimestamp(o['$t'] / 1000)
    return o

def _call(op, *args):
    answer = json.loads(titan_bridge.call(json.dumps([op, args], default=_plain)), object_hook=_decode)
    for e in answer.get('events', ()): _dispatch(e)
    if 'error' in answer: raise Exception(answer['error'])
    return answer.get('ok')

def _plain(v):
    if isinstance(v, (bytes, bytearray)): return list(v)
    if isinstance(v, Struct): return vars(v)
    raise TypeError('%s cannot be sent' % type(v).__name__)

# ---- .NET's manners: value.ToString(), Enum.X.value__, Type.field.SetValue(object, value)

def _format(v, f=None):
    if f is None: return str(v)
    if f[:1] in 'FfNn' and f[1:].isdigit(): return '%.*f' % (int(f[1:]), v)
    if set(f) <= set('0.#'): return '%.*f' % (len(f.partition('.')[2]), v)
    return format(v, f)

class _Float(float):
    def ToString(self, f=None, *_): return _format(float(self), f)
class _Int(int):
    def ToString(self, f=None, *_): return _format(int(self), f)
class _Text(str):
    def ToString(self): return str(self)
    def Contains(self, s): return s in self
    def ToUpper(self): return self.upper()
    def ToLower(self): return self.lower()
class _Chars(bytes):
    """A message's text: .NET has its bytes."""
    def __str__(self): return self.decode('utf-8', 'replace').rstrip('\0')
    __repr__ = __str__
class Received(str):
    """What a socket received: text, as in the Python 2 the samples are written for; bytes(x) and x.decode() give the rest."""
    def decode(self, encoding='utf-8', errors='strict'): return self.encode('latin-1').decode(encoding, errors)
    def __bytes__(self): return self.encode('latin-1')

def _net(v):
    if isinstance(v, bool): return v
    if isinstance(v, int): return _Int(v)
    if isinstance(v, float): return _Float(v)
    if isinstance(v, str): return _Text(v)
    return v

class EnumValue(int):
    def __new__(cls, name, value):
        self = int.__new__(cls, value)
        self.name = name
        return self
    @property
    def value__(self): return int(self)
    def ToString(self): return self.name
    def __str__(self): return self.name
    __repr__ = __str__

class _Enum:
    def __init__(self, name, values):
        self.__dict__['_name'] = name
        for k, v in values.items(): self.__dict__[k] = EnumValue(k, v)
    def __call__(self, v):
        return next((e for e in self.__dict__.values() if isinstance(e, EnumValue) and e == v), _Int(v))
    def __getattr__(self, k): raise AttributeError('%s has no %s' % (self._name, k))

class _FieldOf:
    def __init__(self, name): self.name = name
    def SetValue(self, o, v): setattr(o, self.name, v)
    def GetValue(self, o): return getattr(o, self.name)

class _StructType(type):
    def __getattr__(cls, name):
        if name in cls.__dict__.get('_fields', {}): return _FieldOf(name)
        raise AttributeError('%s has no %s' % (cls.__name__, name))
class Struct(metaclass=_StructType):
    _fields = {}
    def __init__(self, *args, **kw):
        for k, v in self._fields.items(): self.__dict__[k] = list(v) if isinstance(v, list) else v
        for k, v in zip(self._fields, args): self.__dict__[k] = v
        self.__dict__.update(kw)

class Locationwp(Struct):
    _fields = dict(p1=0.0, p2=0.0, p3=0.0, p4=0.0, lat=0.0, lng=0.0, alt=0.0, id=0, options=0, frame=3, Tag=None)
    def Set(self, lat, lng, alt, id):
        self.lat, self.lng, self.alt, self.id = float(lat), float(lng), float(alt), int(id)
        return self
def _item(w, frame=None):
    return dict(command=int(w.id), frame=int(w.frame if frame is None else frame), p1=float(w.p1), p2=float(w.p2), p3=float(w.p3), p4=float(w.p4), lat=float(w.lat), lng=float(w.lng), alt=float(w.alt))

# ---- packets

class _Data:
    def __init__(self, d):
        for k, v in d.items(): setattr(self, k, _Chars(v.encode()) if isinstance(v, str) else v)
class MAVLinkMessage:
    def __init__(self, e):
        self.msgid, self.sysid, self.compid, self.msgtypename = e['msgid'], e['sysid'], e['compid'], e['name']
        self.data = _Data(e['data'])
    def ToStructure(self): return self.data
def _dispatch(e):
    global _calling
    if _calling: return   # a handler that calls something itself is not called again inside that call
    _calling = True
    try:
        m = MAVLinkMessage(e)
        if e['sub'] == 0:
            for h in list(_packet_handlers): h(MAV, m)
        elif e['sub'] in _handlers: _handlers[e['sub']](m)
    except Exception:
        # as in TP, where a handler runs beside the script: it goes on
        import traceback
        traceback.print_exc()
    finally: _calling = False

class _Event:
    def __iadd__(self, h):
        _packet_handlers.append(h)
        _call('everything')
        return self
    def __isub__(self, h):
        if h in _packet_handlers: _packet_handlers.remove(h)
        return self

# ---- cs, MAV, Script

class _Messages:
    def _all(self): return [_Text(m) for m in _call('messages')]
    def Clear(self): _call('clearMessages')
    def __iter__(self): return iter(self._all())
    def __len__(self): return len(self._all())
    def __getitem__(self, i): return self._all()[i]
    def __contains__(self, s): return s in self._all()
    def __str__(self): return str(self._all())
    @property
    def Count(self): return len(self._all())
class _State:
    def __getattr__(self, name):
        if name.startswith('__'): raise AttributeError(name)
        if name == 'messages': return _Messages()
        return _net(_call('cs', name))
    def __setattr__(self, name, value): _call('csSet', name, value)
    def __dir__(self): return _call('csNames')

def _target(args, least):
    """TP has most calls twice, with the vehicle's numbers in front and without."""
    if len(args) >= least + 2 and not isinstance(args[0], str): 
        v = _call('vehicle')
        if (int(args[0]), int(args[1])) != (v['sysid'], v['compid']): raise Exception('A script reaches the vehicle it was started for, %d/%d' % (v['sysid'], v['compid']))
        return args[2:]
    return args

class _Stream:
    @property
    def IsOpen(self): return _call('vehicle')['open']
    def Write(self, data, offset=0, count=None):
        data = bytes(data.encode('latin-1') if isinstance(data, str) else data)
        _call('write', data[offset:] if count is None else data[offset:offset + count])

class _Params(dict):
    def __contains__(self, k): return _call('param', k) is not None
    def __getitem__(self, k):
        v = _call('param', k)
        if v is None: raise KeyError(k)
        return _Float(v)
class _Vehicle:
    @property
    def cs(self): return cs
    @property
    def param(self): return _Params()
    @property
    def sysid(self): return _call('vehicle')['sysid']
    @property
    def compid(self): return _call('vehicle')['compid']

class _Mav:
    OnPacketReceived = _Event()
    BaseStream = _Stream()
    MAV = _Vehicle()
    giveComport = False
    @property
    def sysidcurrent(self): return _call('vehicle')['sysid']
    @property
    def compidcurrent(self): return _call('vehicle')['compid']
    def doCommand(self, *a):
        # the command comes first, or after the vehicle's numbers: 8 or 9 arguments, and 10 or 11
        a = _target(a, 8) if len(a) >= 10 else a
        return _call('command', int(a[0]), [float(x) for x in a[1:8]], a[8] if len(a) > 8 else True)
    def doCommandInt(self, *a):
        a = _target(a, 9) if len(a) >= 11 else a
        return _call('commandInt', int(a[0]), int(a[1]), [float(x) for x in a[2:6]], int(a[6]), int(a[7]), float(a[8]))
    def doARM(self, *a):
        a = _target(a, 1) if len(a) >= 3 else a
        return _call('arm', bool(a[0]), len(a) > 1 and bool(a[1]))
    def doReboot(self, bootloader=False, currentvehicle=True): return _call('command', 246, [3 if bootloader else 1, 0, 0, 0, 0, 0, 0])
    def setMode(self, *a): return _call('setMode', str(a[-1]))
    def setParam(self, *a):
        a = _target(a, 2)
        return _call('setParam', str(a[0]), float(a[1]), len(a) > 2 and bool(a[2]))
    def GetParam(self, *a): return _Float(_call('readParam', str(a[-1])))
    def getParamList(self, *a): return {k: _Float(v) for k, v in _call('params').items()}
    def setWPCurrent(self, *a): return _call('setCurrent', int(_target(a, 1)[0]))
    def getWPCount(self, *a): return _call('count')
    def getWP(self, *a):
        i = _call('item', int(_target(a, 1)[0]))
        return Locationwp(id=i['command'], **{k: v for k, v in i.items() if k != 'command'})
    def getHomePosition(self, *a):
        h = _call('home')
        return Locationwp(lat=h['lat'], lng=h['lng'], alt=h['alt'], id=16, frame=0)
    def setWPTotal(self, count, *a): _call('setCount', int(count))
    def setWP(self, *a):
        a = _target(a, 3) if not isinstance(a[0], Locationwp) else a
        return getattr(MAVLink.MAV_MISSION_RESULT, _call('setItem', _item(a[0], a[2] if len(a) > 2 else None), int(a[1]), int(a[3]) if len(a) > 3 else 0))
    def setWPACK(self, *a): _call('ack')
    def setGuidedModeWP(self, w, setguidedmode=True): _call('guided', _item(w))
    def setNewWPAlt(self, w): _call('setAlt', float(w.alt))
    def setDigicamControl(self, shot): return _call('command', 203, [0, 0, 0, 0, 1 if shot else 0, 0, 0], False)
    def sendPacket(self, o, *a): _call('send', type(o).__name__[len('mavlink_'):-2], o)
    def generatePacket(self, msgid, o, *a): _call('send', int(msgid), o)
    def SubscribeToPacketType(self, msgid, f, *a):
        sub = _call('subscribe', int(msgid))
        _handlers[sub] = f
        return sub
    def UnSubscribeToPacketType(self, sub, *a):
        _handlers.pop(sub, None)
        _call('unsubscribe', sub)

def _sleep(ms):
    end = time.monotonic() + ms / 1000
    while True:
        _call('sleep', max(0, (end - time.monotonic()) * 1000))
        if time.monotonic() >= end: return

class _Conditional: NONE, LT, LTEQ, EQ, GT, GTEQ, NEQ = range(7)
class _Script:
    Conditional = _Conditional
    def mavlink_connection(self, *a, **k): return None
    def recv_match(self, *a, **k): return None
    def Sleep(self, ms): _sleep(ms)
    def ChangeParam(self, name, value): return _call('setParam', str(name), float(value), False)
    def GetParam(self, name):
        v = _call('param', str(name))
        return _Float(0.0 if v is None else v)
    def ChangeMode(self, mode): return _call('setMode', str(mode))
    def WaitFor(self, text, timeout): return _call('waitFor', str(text), timeout)
    def SendRC(self, channel, pwm, sendnow): return _call('rc', int(channel), int(pwm), bool(sendnow))

# ---- the modules a script imports

def _module(name, **members):
    m = types.ModuleType(name)
    m.__dict__.update(members)
    m.__path__ = []
    sys.modules[name] = m
    head, _, tail = name.rpartition('.')
    if head: setattr(sys.modules[head], tail, m)
    return m
def _missing(name, why):
    def get(attr):
        if attr.startswith('__'): raise AttributeError(attr)
        raise AttributeError('%s.%s is part of %s, which scripts do not have here' % (name, attr, why))
    return get

def _mavlink(name):
    if name.startswith('__'): raise AttributeError(name)
    if name.startswith('mavlink_') and name.endswith('_t'):
        fields = _call('fields', name[len('mavlink_'):-2])
        if fields is not None:
            t = _StructType(name, (Struct,), {'_fields': fields})
            setattr(MAVLink, name, t)
            return t
    else:
        values = _call('enum', name)
        if values is not None:
            e = _Enum(name, values)
            setattr(MAVLink, name, e)
            return e
    raise AttributeError('MAVLink has no ' + name)
MAVLink = _module('MAVLink', MAVLinkMessage=MAVLinkMessage)
MAVLink.__getattr__ = _mavlink

class _Delegate:
    def __getitem__(self, types): return lambda f: f
    def __call__(self, f): return f
class _Array:
    def __getitem__(self, t): return lambda items: [0] * items if isinstance(items, int) else list(items)
class _DateTime:
    def __init__(self, d): self._d = d
    def ToString(self, f=None, *_):
        if f is None: return self._d.strftime('%c')
        for net, py in (('yyyy', '%Y'), ('MM', '%m'), ('dd', '%d'), ('HH', '%H'), ('mm', '%M'), ('ss', '%S'), ('fff', '%03d' % (self._d.microsecond // 1000))): f = f.replace(net, py)
        return self._d.strftime(f)
    __str__ = ToString
class _Clock(type):
    Now = property(lambda cls: cls(_datetime.datetime.now()))
    UtcNow = property(lambda cls: cls(_datetime.datetime.now(_datetime.timezone.utc)))
class DateTime(_DateTime, metaclass=_Clock): pass
class _Console:
    @staticmethod
    def WriteLine(v='', *a): print(str(v).format(*a) if a else v)
    @staticmethod
    def Write(v=''): print(v, end='')

System = _module('System', Func=_Delegate(), Action=_Delegate(), Array=_Array(), Byte=int, Int16=int, Int32=int, UInt16=int, UInt32=int, Single=float, Double=float, Boolean=bool, String=str, Object=object,
                 DateTime=DateTime, Console=_Console, Math=types.SimpleNamespace(PI=math.pi, Sin=math.sin, Cos=math.cos, Tan=math.tan, Atan2=math.atan2, Sqrt=math.sqrt, Abs=abs, Pow=pow, Min=min, Max=max, Round=round))
System.__getattr__ = _missing('System', '.NET')
_module('System.Threading', Thread=types.SimpleNamespace(Sleep=lambda ms: _sleep(ms))).__getattr__ = _missing('System.Threading', '.NET')
_module('clr', AddReference=lambda *a: None, AddReferenceByPartialName=lambda *a: None, AddReferenceToFile=lambda *a: None)

class _Speech:
    def SpeakAsync(self, text): _call('asks', {'speak': str(text)})
    Speak = SpeakAsync
    def SpeakAsyncCancelAll(self): _call('asks', {'speak': ''})
    IsReady = True
class _MainType(type):
    def __setattr__(cls, name, value):
        if name == 'speechEnable': _call('asks', {'speech': bool(value)})
        else: type.__setattr__(cls, name, value)
class MainV2(metaclass=_MainType):
    speechEngine = _Speech()
class _Screen:
    def __init__(self, name): self.__dict__['_name'] = name
    def __getattr__(self, attr): raise AttributeError("%s.%s is one of Titan Planner's windows, which scripts do not reach here" % (self._name, attr))
class _FlightPlanner(_Screen):
    def BUT_read_Click(self, *a): _call('asks', {'readMission': True})
FlightPlanner = _FlightPlanner('FlightPlanner')
FlightData = _Screen('FlightData')

cs = _State()
MAV = _Mav()
Script = _Script()
type.__setattr__(MainV2, 'comPort', MAV)
type.__setattr__(MainV2, 'instance', types.SimpleNamespace(FlightPlanner=FlightPlanner, FlightData=FlightData, speechEnable=False))
_module('MissionPlanner', MainV2=MainV2, MAVLinkInterface=_Mav)
_module('MissionPlanner.Utilities', Locationwp=Locationwp)
try:
    import distutils.sysconfig
except ImportError:
    import sysconfig
    _module('distutils')
    _module('distutils.sysconfig', get_python_lib=lambda *a, **k: sysconfig.get_paths()['purelib'])

# ---- sockets: UDP, and TCP to somewhere else; the browser's Python has none

class _Socket:
    AF_INET, AF_INET6, SOCK_STREAM, SOCK_DGRAM, SOL_SOCKET, SO_REUSEADDR, SO_BROADCAST = 2, 10, 1, 2, 1, 2, 6
    def __init__(self, family=2, type=1, proto=0): self._id, self._wait = _call('socket', 'udp' if type == 2 else 'tcp'), None
    def _take(self):
        end = None if self._wait is None else time.monotonic() + self._wait
        while True:
            got = _call('receive', self._id, 250 if end is None else max(0, min(250, (end - time.monotonic()) * 1000)))
            if got: return Received(bytes(got[0]).decode('latin-1')), (got[1], got[2])
            if end is not None and time.monotonic() >= end: raise (_timeout if self._wait else BlockingIOError)('timed out')
    def bind(self, at): _call('bind', self._id, at[0], at[1])
    def connect(self, at): _call('connect', self._id, at[0], at[1])
    def settimeout(self, s): self._wait = s
    def setblocking(self, on): self._wait = None if on else 0
    def setsockopt(self, *a): pass
    def recvfrom(self, n, *a): return self._take()
    def recv(self, n, *a): return self._take()[0]
    def sendto(self, data, *a): return _call('sendTo', self._id, data.encode('latin-1') if type(data) is not bytes and isinstance(data, str) else bytes(data), a[-1][0], a[-1][1])
    def send(self, data, *a): return _call('sendTo', self._id, data.encode() if isinstance(data, str) else bytes(data), None, 0)
    sendall = send
    def close(self): _call('close', self._id)
    def __enter__(self): return self
    def __exit__(self, *a): self.close()
import socket as _socket
_timeout = _socket.timeout
_socket.socket = _Socket
_socket.gethostbyname = lambda h: '127.0.0.1' if h == 'localhost' else h

time.sleep = lambda s: _sleep(s * 1000)
builtins.null = None

_scope = dict(__name__='__main__', MainV2=MainV2.instance, FlightPlanner=FlightPlanner, FlightData=FlightData, Ports=[MAV], MAV=MAV, cs=cs, Script=Script, mavutil=Script, Joystick=None)

def _python2(text):
    """print x, as Python 2 has it: the only difference that stops an old script from being read at all."""
    import re
    def line(m):
        rest = m.group(3).strip()
        if rest.startswith('>>'): return m.group(0)
        comma = rest.endswith(',')
        return '%sprint(%s%s)%s' % (m.group(1), rest.rstrip(','), ", end=' '" if comma and rest else '', m.group(4) or '')
    return re.sub(r'(?m)^([ \t]*(?:(?:if|else|for|while|try|except)\b[^\n#]*:[ \t]*)?)(print)[ \t]+(?!\()([^\n#;]*)(#[^\n]*|;[^\n]*)?$', line, text)

def _run(text, path):
    import linecache, traceback
    text = text.lstrip('\ufeff').replace('\r\n', '\n')
    try:
        try: code = compile(text, path, 'exec', dont_inherit=True)
        except SyntaxError as e:
            if 'print' not in str(e): raise
            text = _python2(text)
            code = compile(text, path, 'exec', dont_inherit=True)
        linecache.cache[path] = (len(text), None, text.splitlines(True), path)
        exec(code, _scope)
    except SystemExit as e:
        return str(e.code) if isinstance(e.code, str) else None
    except BaseException as e:
        tb = e.__traceback__
        while tb and tb.tb_frame.f_code.co_filename != path: tb = tb.tb_next
        return ''.join(traceback.format_exception(type(e), e, tb))
    finally: sys.stdout.flush()
    return None
`
