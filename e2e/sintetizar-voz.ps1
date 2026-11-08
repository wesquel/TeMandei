param([string]$Lista)
# Gera um .wav por item de $Lista (JSON UTF-8: [{ arq, texto }]) com a voz Microsoft Maria Desktop (pt-BR).
Add-Type -AssemblyName System.Speech
$itens = Get-Content -Raw -Encoding UTF8 $Lista | ConvertFrom-Json
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$s.SelectVoice('Microsoft Maria Desktop')
$s.Rate = 1
$s.Volume = 100
foreach ($i in $itens) {
  $s.SetOutputToWaveFile($i.arq)
  $s.Speak($i.texto)
  $s.SetOutputToNull()
}
$s.Dispose()
Write-Host ("OK: " + @($itens).Count + " arquivos de voz")
