export default function (api) {
  api.cache(true)
  return {
    presets: [
      ['babel-preset-expo', { jsxImportSource: 'nativewind' }],
      'nativewind/babel',
    ],
    ignore: [
      filename =>
        typeof filename === 'string' && filename.includes('papaparse.min.js'),
    ],
  }
}
