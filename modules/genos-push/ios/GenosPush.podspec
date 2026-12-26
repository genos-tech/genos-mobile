Pod::Spec.new do |s|
  s.name           = 'GenosPush'
  s.version        = '1.0.0'
  s.summary        = 'The key that opens a notification on this phone'
  s.description    = 'Makes and removes the key the server seals notification text with'
  s.license        = 'UNLICENSED'
  s.author         = 'Genos'
  s.homepage       = 'https://genosai.dev'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/genos-tech/genos-mobile.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = '*.swift'
  s.resources = 'mark-*.png'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
