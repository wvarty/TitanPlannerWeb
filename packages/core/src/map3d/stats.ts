/** The latest frames' times, for Stats For Nerds. TP Rendering/FrameStats.cs. */
export class FrameStats {
  readonly #intervals: Float32Array
  readonly #cpu: Float32Array
  #next = 0
  count = 0
  readonly capacity: number

  constructor(capacity: number) {
    this.capacity = capacity
    this.#intervals = new Float32Array(capacity)
    this.#cpu = new Float32Array(capacity)
  }
  add(interval: number, cpu: number): void {
    this.#intervals[this.#next] = interval
    this.#cpu[this.#next] = cpu
    this.#next = (this.#next + 1) % this.capacity
    this.count = Math.min(this.count + 1, this.capacity)
  }
  /** ms between frames, the oldest first */
  interval(i: number): number {
    return this.#intervals[(this.#next - this.count + i + this.capacity) % this.capacity]!
  }
  cpu(i: number): number {
    return this.#cpu[(this.#next - this.count + i + this.capacity) % this.capacity]!
  }
  #mean(of: (i: number) => number, samples: number): number {
    const n = Math.min(samples, this.count)
    let sum = 0
    for (let i = this.count - n; i < this.count; i++) sum += of(i)
    return n ? sum / n : 0
  }
  currentFps = (samples = 30): number => 1000 / Math.max(0.001, this.#mean((i) => this.interval(i), samples))
  averageFps = (): number => this.currentFps(this.count)
  /** by the slowest frame */
  lowFps(): number {
    let worst = 0
    for (let i = 0; i < this.count; i++) worst = Math.max(worst, this.interval(i))
    return 1000 / Math.max(0.001, worst)
  }
  meanCpu = (samples = 30): number => this.#mean((i) => this.cpu(i), samples)
}
