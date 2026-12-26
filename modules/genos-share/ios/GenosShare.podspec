Pod::Spec.new do |s|
  s.name           = 'GenosShare'
  s.version        = '1.0.0'
  s.summary        = 'What was shared into Genos from another app'
  s.description    = 'Hands the app what its share extension put into the folder they share'
  s.license        = 'UNLICENSED'
  s.author         = 'Genos'
  s.homepage       = 'https://genosai.dev'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/genos-tech/genos-mobile.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = '*.swift'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
