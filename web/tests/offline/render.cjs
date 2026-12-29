// Common loader for isolated UI checks. Run from web/. Import only the local modules the
// test needs, replacing framework navigation and persistence with the supplied adapters.
const { readFileSync, existsSync } = require('node:fs');
const { resolve, dirname } = require('node:path');
const ts = require('typescript');
module.exports = function renderer(stubs, replace = () => undefined) {
  const cache = new Map();
  function load(file) {
    if (cache.has(file)) return cache.get(file);
    const result = {};
    cache.set(file, result);
    const js = ts.transpileModule(readFileSync(file, 'utf8'), {
      fileName: file,
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    }).outputText;
    const dependency = (name) => {
      if (Object.hasOwn(stubs, name)) return stubs[name];
      if (name.endsWith('.css')) return {};
      const path = name.startsWith('@/') ? resolve(name.slice(2)) : name.startsWith('.') ? resolve(dirname(file), name) : null;
      if (!path) return require(name);
      if (path.endsWith('.json')) return require(path);
      const standIn = replace(path, name);
      if (standIn !== undefined) return standIn;
      const src = [path + '.ts', path + '.tsx'].find(existsSync);
      if (!src) throw Error('Unexpected dependency ' + name);
      return load(src);
    };
    new Function('exports', 'require', js)(result, dependency);
    return result;
  }
  return load;
};
