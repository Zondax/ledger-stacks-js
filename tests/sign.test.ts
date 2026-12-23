import StacksApp, { LedgerError } from '../src'

const PATH = "m/44'/5757'/0'/0/3"
const SERIALIZED_PATH = '2c0000807d160080000000800000000003000000'
const MESSAGE = Buffer.alloc(300, 0xab)

// Answers 0x9000 until call `failAt`, which is refused with `statusCode`
function makeApp(failAt = -1, statusCode = 0) {
  const calls: any[] = []
  const transport: any = {
    send: (cla: number, ins: number, p1: number, p2: number, data: Buffer) => {
      calls.push({ cla, ins, p1, p2, data: data.toString('hex') })
      return calls.length - 1 === failAt ? Promise.reject({ statusCode }) : Promise.resolve(Buffer.from([0x90, 0x00]))
    },
  }
  return { app: new StacksApp(transport), calls }
}

describe('sign', () => {
  test('sends only the path and P2 = 0 without options', async () => {
    for (const options of [undefined, {}, { vaultKeyIndex: undefined }]) {
      const { app, calls } = makeApp()
      const response = await app.sign(PATH, MESSAGE, options)
      expect(response.returnCode).toBe(LedgerError.NoErrors)
      expect(calls.map(c => [c.ins, c.p1, c.p2])).toEqual([
        [2, 0, 0],
        [2, 1, 0],
        [2, 2, 0],
      ])
      expect(calls[0].data).toBe(SERIALIZED_PATH)
    }
  })

  test('sends the vault key index after the path, with P2 = 1 on that chunk only', async () => {
    for (const [vaultKeyIndex, hex] of [
      [0, '00000000'],
      [0x01020304, '04030201'],
      [0x7fffffff, 'ffffff7f'],
    ] as const) {
      const { app, calls } = makeApp()
      await app.sign(PATH, MESSAGE, { vaultKeyIndex })
      expect(calls[0].data).toBe(SERIALIZED_PATH + hex)
      expect(calls.map(c => c.p2)).toEqual([1, 0, 0])
      expect(calls[1].data + calls[2].data).toBe(MESSAGE.toString('hex'))
    }
  })

  test('refuses an invalid vault key index without calling the device', async () => {
    for (const vaultKeyIndex of [-1, 1.5, NaN, 0x80000000]) {
      const { app, calls } = makeApp()
      const response = await app.sign(PATH, MESSAGE, { vaultKeyIndex })
      expect(response.returnCode).not.toBe(LedgerError.NoErrors)
      expect(response.errorMessage).toContain('Invalid vault key index')
      expect(calls).toHaveLength(0)
    }
  })

  test('stops and reports the error when an older app refuses the first chunk', async () => {
    const { app, calls } = makeApp(0, LedgerError.InvalidP1P2)
    const response = await app.sign(PATH, MESSAGE, { vaultKeyIndex: 1 })
    expect(response.returnCode).toBe(LedgerError.InvalidP1P2)
    expect(calls).toHaveLength(1)
  })
})
