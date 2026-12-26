// TP MissionPlannerTests/Mavlink/CameraSettingsTests.cs, under its names
import { describe, expect, test } from 'vitest'
import { parseFtpAddress } from '@tgcs/core/camera/address.ts'
import { CameraDefinition, MAX_DEFINITION, MAX_OPTIONS, MAX_PARAMETERS, type CameraValue } from '@tgcs/core/camera/definition.ts'
import { CameraSettingsSession, type SessionSend } from '@tgcs/core/camera/session.ts'
import { unxz } from '@tgcs/core/camera/xz.ts'

const Xml = `<mavlinkcamera><definition version='1'><model>Test Camera</model></definition><parameters>
<parameter name='MODE' type='uint32' control='0'><options>
 <option name='Auto' value='0'><exclusions><exclude>GAIN</exclude></exclusions></option>
 <option name='Manual' value='1'><parameterranges><parameterrange parameter='ISO' condition='GAIN&gt;=2 AND ENABLED=1'><roption name='Low' value='100'/></parameterrange></parameterranges></option>
</options><updates><update>GAIN</update><update>ISO</update></updates></parameter>
<parameter name='ENABLED' type='bool'/>
<parameter name='GAIN' type='float' min='0' max='10' step='0.5'/>
<parameter name='ISO' type='uint32'><options><option name='Low' value='100'/><option name='High' value='200'/></options></parameter>
<parameter name='SERIAL' type='uint64' readonly='1'/>
<parameter name='RESET' type='uint8' writeonly='1'/>
<parameter name='VENDOR' type='custom' default='opaque'/>
</parameters></mavlinkcamera>`
const define = (xml = Xml) => new CameraDefinition(new TextEncoder().encode(xml))
const wrap = (content: string) => define(`<mavlinkcamera><definition/><parameters>${content}</parameters></mavlinkcamera>`)
const ACCEPTED = 0, FAILED = 2, IN_PROGRESS = 3
type Sent = { name: string; param_id?: string } & Record<string, unknown>

function open(definition = define()) {
  const sent: Sent[] = []
  const send: SessionSend = (name, values) => void sent.push({ name, ...values } as Sent)
  const session = new CameraSettingsSession(definition, 7, 100, send)
  const p = (name: string) => definition.parameters.get(name)!
  return {
    session, sent,
    value: (name: string, text: string, now = 0) => session.receive({ name, value: p(name).encode(p(name).convert(text)), type: p(name).wireType }, now),
    ack: (name: string, text: string, ack: number, now = 0) => session.receive({ name, value: p(name).encode(p(name).convert(text)), type: p(name).wireType, ack }, now),
    reads: () => sent.filter((s) => s.name === 'PARAM_EXT_REQUEST_READ').map((s) => s.param_id),
  }
}

describe('CameraSettingsTests', () => {
  test('BinaryEncodingPreservesAllNumericTypesAndFullWidthIntegers', () => {
    const types = ['uint8', 'int8', 'uint16', 'int16', 'uint32', 'int32', 'uint64', 'int64', 'float', 'double']
    const values = ['255', '-128', '65535', '-32768', '4294967295', '-2147483648', '18446744073709551615', '-9223372036854775808', '0.1', '1.2345678901234567']
    types.forEach((type, i) => {
      const p = wrap(`<parameter name='X' type='${type}'/>`).parameters.get('X')!
      const value = p.convert(values[i]!)
      const bytes = p.encode(value)
      expect(bytes.length).toBe(128)
      expect(p.decode(bytes, i + 1)).toBe(value)
    })
    const gain = define().parameters.get('GAIN')!
    expect([...gain.encode(1.5).subarray(0, 4)]).toEqual([0, 0, 0xc0, 0x3f])
    expect(() => gain.decode(gain.encode(1), 5)).toThrow()
    expect(() => gain.convert('NaN')).toThrow()
  })
  test('XmlRulesUseCurrentValuesAndRefreshDependentOptions', () => {
    const d = define()
    const values = new Map<string, CameraValue>([['MODE', 0], ['GAIN', 3], ['ENABLED', 1]])
    for (const name of ['GAIN', 'MODE', 'VENDOR']) expect(d.controls(values).has(name)).toBe(false)
    values.set('MODE', 1)
    expect(d.controls(values).has('GAIN')).toBe(true)
    expect(d.controls(values).get('ISO')).toHaveLength(1)
    expect(() => d.parameters.get('ISO')!.validate('200', d.controls(values).get('ISO')!)).toThrow()
    values.set('ENABLED', 0)
    expect(d.controls(values).get('ISO')).toHaveLength(2)
    expect(d.parameters.get('MODE')!.updates).toEqual(['GAIN', 'ISO'])
  })
  test('NumericLimitsStepsAndBooleanValuesAreValidated', () => {
    const p = define().parameters.get('GAIN')!
    expect(p.validate('2.5', p.options)).toBe(2.5)
    expect(() => p.validate('2.6', p.options)).toThrow('steps of 0.5')
    expect(() => p.validate('11', p.options)).toThrow('Maximum: 10')
    expect(() => define().parameters.get('ENABLED')!.convert('2')).toThrow()
    const wide = wrap("<parameter name='W' type='uint64' min='18446744073709551610' max='18446744073709551615' step='2'/>").parameters.get('W')!
    expect(wide.validate('18446744073709551614', wide.options)).toBe(18446744073709551614n)
    expect(() => wide.validate('18446744073709551615', wide.options)).toThrow()
  })
  test('WritesRequireCameraValuesAndAcknowledgements', () => {
    const { session, sent, value, ack } = open()
    expect([session.canEdit('GAIN'), session.canEdit('SERIAL'), session.canEdit('RESET')]).toEqual([false, false, true])
    value('MODE', '1')
    value('GAIN', '1')
    session.setValue('GAIN', '2.5', 0)
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ name: 'PARAM_EXT_SET', target_system: 7, target_component: 100, param_type: 9 })
    expect([...(sent[0]!['param_value'] as Uint8Array).subarray(0, 4)]).toEqual([0, 0, 0x20, 0x40])
    value('GAIN', '2.5') // a read cannot complete a write
    expect([session.isPending('GAIN'), session.values.get('GAIN')]).toEqual([true, 1])
    ack('GAIN', '2.5', ACCEPTED)
    expect([session.isPending('GAIN'), session.values.get('GAIN')]).toEqual([false, 2.5])
  })
  test('AcceptedCameraAdjustedValuesAreDisplayedAndReadBack', () => {
    const { session, sent, value, ack } = open()
    value('MODE', '1')
    value('GAIN', '1')
    session.setValue('GAIN', '2.5', 0)
    ack('GAIN', '2', ACCEPTED)
    expect([session.isPending('GAIN'), session.values.get('GAIN')]).toEqual([false, 2])
    session.tick(0)
    expect(sent.at(-1)!.name).toBe('PARAM_EXT_REQUEST_READ')
  })
  test('InProgressStopsResendsAndHasAnAbsoluteDeadline', () => {
    const { session, sent, ack } = open()
    session.setValue('RESET', '1', 0)
    ack('RESET', '0', IN_PROGRESS, 1000)
    session.tick(10_000)
    expect([session.isPending('RESET'), sent.length]).toEqual([true, 1])
    ack('RESET', '0', IN_PROGRESS, 29_000)
    session.tick(31_000)
    expect(session.isPending('RESET')).toBe(false)
    expect(session.errors.get('RESET')).toContain('timed out')
  })
  test('RejectedAndLostWritesReadBackStateAndKeepTheErrorVisible', () => {
    const { session, sent, value, ack } = open()
    value('MODE', '1')
    value('GAIN', '1')
    session.setValue('GAIN', '2', 0)
    ack('GAIN', '1', FAILED)
    expect(session.canEdit('GAIN')).toBe(false)
    session.tick(0)
    expect(sent.at(-1)!.name).toBe('PARAM_EXT_REQUEST_READ')
    value('GAIN', '1')
    expect(session.canEdit('GAIN')).toBe(true)
    expect(session.errors.get('GAIN')).toContain('rejected')
    session.setValue('GAIN', '3', 0)
    for (const t of [2000, 4000, 6000]) session.tick(t)
    expect([session.isPending('GAIN'), session.canEdit('GAIN')]).toEqual([false, false])
    expect(session.errors.get('GAIN')).toContain('timed out')
    expect(sent.filter((s) => s.name === 'PARAM_EXT_SET')).toHaveLength(4)
    value('GAIN', '3', 7000)
    expect(session.canEdit('GAIN')).toBe(true)
    expect(session.errors.get('GAIN')).toContain('current camera value has been read back')
  })
  test('LostReadsArePacedRetriedAndReported', () => {
    const { session, sent, value, reads } = open()
    session.requestAll(0)
    expect(sent).toHaveLength(1)
    value('MODE', '1')
    session.tick(2000)
    expect(reads().length).toBeLessThanOrEqual(5)
    expect(reads()).not.toContain('MODE')
    expect(reads()).not.toContain('RESET')
    for (let i = 3; i <= 10; i++) session.tick(i * 1000)
    expect(session.errors.has('GAIN')).toBe(true)
    expect(session.canEdit('GAIN')).toBe(false)
  })
  test('ChangingAParameterReadsItsDependencies', () => {
    const { session, value, reads } = open()
    value('MODE', '0')
    value('MODE', '1')
    session.tick(1000)
    expect(reads().sort()).toEqual(['GAIN', 'ISO'])
  })
  test('IdleSessionsDoNotPollAndExplicitRefreshStillRequestsValues', () => {
    const { session, sent, value } = open()
    session.requestAll(0)
    for (const p of session.definition.parameters.values()) if (!p.writeOnly && p.wireType !== 11) value(p.name, p.name === 'ISO' ? '100' : '0')
    session.receive({ name: 'VENDOR', value: new Uint8Array(128), type: 11 }, 0)
    expect(session.status).toBe('Camera settings up to date')
    sent.length = 0
    for (let s = 1; s <= 120; s++) session.tick(s * 1000)
    expect(sent).toHaveLength(0)
    session.requestAll(121_000)
    expect(sent.map((s) => s.name)).toEqual(['PARAM_EXT_REQUEST_LIST'])
  })
  test('RangeOnlyParametersAllowFreeValuesWhenTheirRangeIsInactive', () => {
    const d = define(Xml.replace(/<parameter name='ISO'.*<\/parameter>/, "<parameter name='ISO' type='uint32'/>"))
    const values = new Map<string, CameraValue>([['MODE', 1], ['GAIN', 3], ['ENABLED', 1]])
    const iso = d.parameters.get('ISO')!
    expect(iso.options).toHaveLength(0)
    expect(() => iso.validate('200', d.controls(values).get('ISO')!)).toThrow()
    expect(iso.validate('100', d.controls(values).get('ISO')!)).toBe(100)
    values.set('MODE', 0)
    expect(iso.validate('200', d.controls(values).get('ISO')!)).toBe(200)
  })
  test('IdenticalCustomValuesDoNotRepeatedlyReadDependencies', () => {
    const { session, sent } = open(define(Xml.replace("type='custom' default='opaque'/>", "type='custom'><updates><update>GAIN</update></updates></parameter>")))
    const data = new Uint8Array(128)
    for (const value of [data, data.slice()]) session.receive({ name: 'VENDOR', value, type: 11 }, 0)
    session.tick(1000)
    expect(sent).toHaveLength(0)
    const other = data.slice()
    other[0] = 1
    session.receive({ name: 'VENDOR', value: other, type: 11 }, 1000)
    session.tick(2000)
    expect(sent.map((s) => s.name)).toEqual(['PARAM_EXT_REQUEST_READ'])
  })
  test('DefinitionRejectsDtdDuplicatesAndOversizedInput', () => {
    expect(() => define("<!DOCTYPE mavlinkcamera [<!ENTITY x SYSTEM 'file:///etc/passwd'>]><mavlinkcamera><definition/></mavlinkcamera>")).toThrow()
    expect(() => define(Xml.replace("name='GAIN' type='float'", "name='MODE' type='float'"))).toThrow('Duplicate')
    expect(() => new CameraDefinition(new Uint8Array(MAX_DEFINITION + 1))).toThrow('too large')
  })
  test('DefinitionLimitsParameterAndOptionCountsBeforeBuildingControls', () => {
    const many = (n: number, f: (i: number) => string) => Array.from({ length: n }, (_, i) => f(i)).join('')
    const parameters = many(MAX_PARAMETERS, (i) => `<parameter name='P${i}' type='uint32'/>`)
    expect(wrap(parameters).parameters.size).toBe(MAX_PARAMETERS)
    expect(() => wrap(`${parameters}<parameter name='EXTRA' type='uint32'/>`)).toThrow()
    const options = many(MAX_OPTIONS, (i) => `<option name='Choice' value='${i}'/>`)
    const withOptions = (o: string) => wrap(`<parameter name='X' type='uint32'><options>${o}</options></parameter>`).parameters.get('X')!
    expect(withOptions(options).options).toHaveLength(MAX_OPTIONS)
    expect(() => withOptions(`${options}<option value='512'/>`)).toThrow()
    const ranges = options.replaceAll('option ', 'roption ')
    const withRange = (c: string) => withOptions(`<option value='0'><parameterranges><parameterrange parameter='X'>${c}</parameterrange></parameterranges></option>`)
    expect(withRange(ranges).options[0]!.ranges[0]!.options).toHaveLength(MAX_OPTIONS)
    expect(() => withRange(`${ranges}<roption value='512'/>`)).toThrow()
  })
  test('XzCompressedDefinitionsAreDecoded', () => {
    const data = Uint8Array.from(atob('/Td6WFoAAATm1rRGAgAhARYAAAB0L+Wj4ABcAEFdAB4bSCeZ16KIhYkKUZWWc6ppnTBIm0GdYyH9Kqe98DP5Nry4q9sMG6jm2kH5I+aWzcYHV/tr6Jd2aOvA89QdC5IAAAAAALwYQAsD6KLGAAFdXXu7SToftvN9AQAAAAAEWVo='), (c) => c.charCodeAt(0))
    expect(new CameraDefinition(data).model).toBe('XZ Camera')
    expect(() => unxz(data, 50)).toThrow('Too large')
    const damaged = data.slice()
    damaged[60]! ^= 0xff
    expect(() => unxz(damaged, 1e6)).toThrow()
  })
  test('MavFtpUrisPreserveCameraTargetsAndDecodeFilenames', () => {
    expect(parseFtpAddress('mftp://[;comp=101]/camera%20settings.xml', 0xffffffff, 100)).toEqual({ system: 0xffffffff, component: 101, path: '/camera settings.xml' })
    expect(parseFtpAddress('mavftp://42:102/camera.xml', 7, 100)).toMatchObject({ system: 42, component: 102 })
    expect(parseFtpAddress('mftp:///camera.xml', 7, 100)).toMatchObject({ system: 7, component: 100 })
    expect(() => parseFtpAddress('mftp://[;comp=0]/camera.xml', 7, 100)).toThrow()
    expect(() => parseFtpAddress('mftp:///bad%00.xml', 7, 100)).toThrow()
  })
  test('XmlOptionsUseExactFloatWireValues', () => {
    const p = wrap("<parameter name='F' type='float'><options><option name='A' value='1'/><option name='B' value='1.00000011920928955078125'/></options></parameter>").parameters.get('F')!
    expect(p.options[0]!.value).not.toBe(p.options[1]!.value)
    expect(p.validate('1.00000011920928955078125', p.options)).toBe(p.options[1]!.value)
  })
  test('translations, and what the window is shown', () => {
    const d = new CameraDefinition(new TextEncoder().encode(`<mavlinkcamera><definition/><parameters><parameter name='WB' type='bool'><description>White Balance</description></parameter><parameter name='F' type='float' min='0.1' max='9'/></parameters>
      <localization><locale name='de_DE'><strings original='White Balance' translated='Weißabgleich'/><strings original='On' translated='Ein'/></locale></localization></mavlinkcamera>`), 'de-AT')
    const { session, value } = open(d)
    value('WB', '1')
    value('F', '0.3')
    expect(session.view()).toMatchObject({ model: 'Camera', status: 'Camera settings up to date — 2/2 settings read', rows: [{ description: 'Weißabgleich', value: '1', options: [{ label: 'Off' }, { label: 'Ein', value: '1' }], editable: true }, { value: '0.3', min: '0.1', max: '9' }] })
  })
})
