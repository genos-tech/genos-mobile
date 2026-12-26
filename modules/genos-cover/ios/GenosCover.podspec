Pod::Spec.new do |s|
  s.name           = 'GenosCover'
  s.version        = '1.0.0'
  s.summary        = 'Covers the screen in the app switcher'
  s.description    = 'The system keeps a picture of the last screen: it shows the Genos mark and nothing of a chat'
  s.license        = 'UNLICENSED'
  s.author         = 'Genos'
  s.homepage       = 'https://genosai.dev'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/genos-tech/genos-mobile.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = '*.swift'
  # The Genos mark, cut from `assets/app-icon-dark.png` at 96 points wide.
  s.resources = '*.png'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
