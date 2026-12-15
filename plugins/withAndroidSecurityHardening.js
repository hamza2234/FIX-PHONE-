const {withAndroidManifest} = require('expo/config-plugins')

/*
 * النسخ الاحتياطي يحفظ بيانات التطبيق (ومنها جلسة الحساب) في Google Drive،
 * فاستعادة النسخة على هاتف آخر تمنح الجهاز الجديد جلسة صالحة تتجاوز ربط
 * الجهاز. نُغلق النسخ الاحتياطي. ونحذف SYSTEM_ALERT_WINDOW لأنه لا يخدم
 * التطبيق في الإصدار ويُستخدم في هجمات النوافذ المتراكبة.
 */
module.exports = function withAndroidSecurityHardening(appConfig) {
  return withAndroidManifest(appConfig, function (decoratedAppConfig) {
    try {
      const manifest = decoratedAppConfig.modResults.manifest
      const app = manifest.application?.[0]
      if (app) {
        app.$['android:allowBackup'] = 'false'
        app.$['android:fullBackupContent'] = 'false'
      }
      const perms = manifest['uses-permission'] || []
      manifest['uses-permission'] = perms.filter(
        p => p.$?.['android:name'] !== 'android.permission.SYSTEM_ALERT_WINDOW',
      )
    } catch (e) {
      console.error(`withAndroidSecurityHardening failed`, e)
    }
    return decoratedAppConfig
  })
}
