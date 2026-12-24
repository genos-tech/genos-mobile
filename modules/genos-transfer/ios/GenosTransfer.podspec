Pod::Spec.new do |s|
  s.name           = 'GenosTransfer'
  s.version        = '1.0.0'
  s.summary        = 'Moves files between the device and the Genos server, and keeps no web cache'
  s.description    = 'Streams a file, never follows a redirect and keeps nothing in a cache'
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
