const tasks = ["Compiling modules", "Bundling assets", "Optimizing chunks",
               "Running tests", "Syncing cache", "Building components"];
const pick = () => tasks[Math.floor(Math.random() * tasks.length)];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  while (true) {
    const task = pick();
    for (let i = 0; i <= 100; i += 5) {
      const bar = "#".repeat(i / 5) + "-".repeat(20 - i / 5);
      process.stdout.write(`\r[${bar}] ${i}% ${task}`.padEnd(60));
      await sleep(50 + Math.random() * 200);
    }
    console.log(`\n\x1b[32m[DONE]\x1b[0m ${task}\n`);
    await sleep(500);
  }
})();