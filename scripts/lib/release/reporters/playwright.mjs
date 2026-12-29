// Playwright-Reporter für `npm run release`: meldet fertige Tests als `::progress <fertig>/<gesamt>`;
// übersprungene zählen mit, Wiederholungen eines Tests nur einmal
export default class ProgressReporter {
  #done = new Set();
  #total = 0;
  #write;

  constructor({ write = (text) => process.stdout.write(text) } = {}) {
    this.#write = write;
  }

  onBegin(_config, suite) {
    this.#total = suite.allTests().length;
    this.#report();
  }

  onTestEnd(test) {
    this.#done.add(test.id);
    this.#report();
  }

  /** Der Reporter `list` daneben bleibt für die Ausgabe zuständig */
  printsToStdio() {
    return false;
  }

  #report() {
    this.#write(`::progress ${this.#done.size}/${this.#total}\n`);
  }
}
