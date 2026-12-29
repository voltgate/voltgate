// Vitest-Reporter für `npm run release`: meldet fertige Testdateien als `::progress <fertig>/<gesamt>`.
// Zu Beginn ist nur die Zahl der Dateien bekannt, nicht die der Tests
export default class ProgressReporter {
  #done = 0;
  #total = 0;
  #write;

  constructor({ write = (text) => process.stdout.write(text) } = {}) {
    this.#write = write;
  }

  onTestRunStart(specifications) {
    this.#total = specifications.length;
    this.#report();
  }

  onTestModuleEnd() {
    this.#done += 1;
    this.#report();
  }

  #report() {
    this.#write(`::progress ${this.#done}/${this.#total}\n`);
  }
}
