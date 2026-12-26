Pod::Spec.new do |s|
  s.name           = 'GenosPasskey'
  s.version        = '1.0.0'
  s.summary        = 'Signs in with a passkey of genosai.dev'
  s.description    = 'Asks the system for a passkey the person has. It makes none, and keeps nothing'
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
