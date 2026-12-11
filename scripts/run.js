// Launches the game (npm start, smoke, perf, ...) with this script's flags and exits with its code.
const launch = require('./launch');

launch(process.argv.slice(2), { stdio: 'inherit' }).on('exit', (code) => process.exit(code ?? 0));
