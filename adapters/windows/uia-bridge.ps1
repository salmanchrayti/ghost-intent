$ErrorActionPreference = 'Stop'
$utf8NoBom = New-Object System.Text.UTF8Encoding -ArgumentList $false
[Console]::InputEncoding = $utf8NoBom
[Console]::OutputEncoding = $utf8NoBom
$payloadText = [Console]::In.ReadToEnd()
try {
  $payload = $payloadText | ConvertFrom-Json
  Add-Type -AssemblyName UIAutomationClient
  Add-Type -AssemblyName UIAutomationTypes
  $root = [System.Windows.Automation.AutomationElement]::RootElement

  function Get-TargetElement($spec) {
    $windows = $root.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition)
    $window = $null
    foreach ($candidate in $windows) {
      $current = $candidate.Current
      $isMatch = $true
      if ($spec.window -and $current.Name -notlike "*$($spec.window)*") { $isMatch = $false }
      if ($spec.processId -and $current.ProcessId -ne [int]$spec.processId) { $isMatch = $false }
      if ($spec.application -and $current.Name -notlike "*$($spec.application)*") {
        try {
          $p = Get-Process -Id $current.ProcessId -ErrorAction Stop
          $expectedProcess = [string]$spec.application
          if ($expectedProcess -eq 'paint') { $expectedProcess = 'mspaint' }
          if ($expectedProcess -eq 'calculator') { $expectedProcess = 'calc' }
          if ($expectedProcess -eq 'files') { $expectedProcess = 'explorer' }
          if ($p.ProcessName -ne $expectedProcess) { $isMatch = $false }
        } catch { $isMatch = $false }
      }
      if ($isMatch) { $window = $candidate; break }
    }
    if (-not $window) { throw 'TARGET_WINDOW_NOT_FOUND' }
    if ($spec.windowOnly) { return $window }

    $id = [string]$spec.automationId
    if (-not $id) { $id = [string]$spec.id }
    $name = [string]$spec.name
    $role = [string]$spec.role
    $all = $window.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
    foreach ($element in $all) {
      $c = $element.Current
      if ($id -and $c.AutomationId -ne $id) { continue }
      if ($name -and $c.Name -ine $name) { continue }
      if ($role -and $c.ControlType.ProgrammaticName.ToLowerInvariant() -notlike "*$($role.ToLowerInvariant())*") { continue }
      return $element
    }
    throw 'TARGET_ELEMENT_NOT_FOUND'
  }

  $result = $null
  switch ([string]$payload.operation) {
    'inspect_windows' {
      $items = @()
      $windows = $root.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition)
      foreach ($w in $windows) {
        $c = $w.Current
        $items += [pscustomobject]@{ name=$c.Name; processId=$c.ProcessId; automationId=$c.AutomationId; className=$c.ClassName; offscreen=$c.IsOffscreen }
      }
      $result = @{ windows=$items }
    }
    'inspect_tree' {
      $window = Get-TargetElement @{ application=$payload.target.application; window=$payload.target.window; windowOnly=$true }
      $all = $window.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
      $items = @()
      $limit = [Math]::Max(1, [Math]::Min(500, [int]$payload.limit))
      foreach ($element in $all) {
        if ($items.Count -ge $limit) { break }
        $c = $element.Current
        $r = $c.BoundingRectangle
        $items += [pscustomobject]@{ name=$c.Name; automationId=$c.AutomationId; controlType=$c.ControlType.ProgrammaticName; className=$c.ClassName; offscreen=$c.IsOffscreen; bounds=@{x=$r.X;y=$r.Y;width=$r.Width;height=$r.Height} }
      }
      $result = @{ controls=$items; truncated=($all.Count -gt $items.Count) }
    }
    'find' {
      $element = Get-TargetElement $payload.target
      $c = $element.Current
      $result = @{ found=$true; name=$c.Name; automationId=$c.AutomationId; controlType=$c.ControlType.ProgrammaticName; processId=$c.ProcessId; offscreen=$c.IsOffscreen; bounds=@{x=$c.BoundingRectangle.X;y=$c.BoundingRectangle.Y;width=$c.BoundingRectangle.Width;height=$c.BoundingRectangle.Height} }
    }
    'invoke' {
      $element = Get-TargetElement $payload.target
      $pattern = $null
      if ($element.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$pattern)) { $pattern.Invoke(); $result = @{ ok=$true; action='invoke' } }
      elseif ($element.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$pattern)) { $pattern.Select(); $result = @{ ok=$true; action='select' } }
      else { throw 'SUPPORTED_CONTROL_PATTERN_NOT_FOUND' }
    }
    'select' {
      $element = Get-TargetElement $payload.target
      $pattern = $null
      if ($element.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$pattern)) { $pattern.Select(); $result = @{ ok=$true; selected=$true } }
      elseif ($element.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$pattern)) { $pattern.Invoke(); $result = @{ ok=$true; selected=$true; via='invoke' } }
      else { throw 'SELECTION_PATTERN_NOT_FOUND' }
    }
    'read_value' {
      $element = Get-TargetElement $payload.target
      $pattern = $null
      if ($element.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$pattern)) { $text = $pattern.Current.Value }
      elseif ($element.TryGetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern, [ref]$pattern)) { $text = $pattern.DocumentRange.GetText(-1) }
      else { $text = $element.Current.Name }
      $result = @{ value=$text }
    }
    'set_value' {
      $element = Get-TargetElement $payload.target
      $pattern = $null
      if ($element.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$pattern)) { $pattern.SetValue([string]$payload.value); $result = @{ ok=$true; valueSet=$true } }
      else { throw 'VALUE_PATTERN_NOT_FOUND' }
    }
    'matches' {
      $element = Get-TargetElement $payload.target
      $c = $element.Current
      $actual = $null
      $pattern = $null
      if ($element.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$pattern)) { $actual = ([string]$pattern.Current.IsSelected).ToLowerInvariant() }
      elseif ($element.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$pattern)) { $actual = ([string]($pattern.Current.ToggleState -ne [System.Windows.Automation.ToggleState]::Off)).ToLowerInvariant() }
      else { $actual = $c.Name }
      $expected = ([string]$payload.expected).ToLowerInvariant()
      $result = @{ matched=($actual -eq $expected); actual=$actual }
    }
    default { throw 'UNSUPPORTED_UIA_OPERATION' }
  }
  $result | ConvertTo-Json -Depth 8 -Compress
} catch {
  @{ error=$_.Exception.Message } | ConvertTo-Json -Compress
  exit 1
}
