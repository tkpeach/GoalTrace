import { packager } from '@electron/packager';

const platform = process.argv[2] ?? process.platform;
const arch = process.argv[3] ?? process.arch;
const paths = await packager({
  dir: '.',
  name: 'GoalTrace',
  appBundleId: 'com.goaltrace.desktop',
  appCategoryType: 'public.app-category.productivity',
  platform,
  arch,
  out: 'dist',
  asar: true,
  electronZipDir: process.env.GOALTRACE_ELECTRON_ZIPS,
  ignore: /^\/(?:dist|design|examples|test|\.git(?:ignore)?|README\.md)(?:\/|$)/
});
for (const path of paths) console.log(path);
