import type { EngineInterface } from 'claude-code'

import type { ProcessSample, Reading } from './monitor-measure.js'

// Windows is asked through PowerShell, which is far heavier to start than a shell, so the
// monitor measures there less often. It gives no process its swap, nor the time of a
// child that has ended.

// PowerShell may take seconds to start the first time.
const RUN_TIMEOUT_MS = 15_000

// Lines cut by `|`: the session's processes, then the machine. No double quote is used,
// so the script passes as one argument unchanged. A child older than its parent is not
// its child: Windows gives an ended process's number to another.
const SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
$all = @(Get-CimInstance -Query 'SELECT ProcessId, ParentProcessId, Name, WorkingSetSize, KernelModeTime, UserModeTime, CreationDate, CommandLine FROM Win32_Process')
$byId = @{}
$below = @{}
foreach ($p in $all) {
  $byId[[int]$p.ProcessId] = $p
  $parent = [int]$p.ParentProcessId
  if (-not $below[$parent]) { $below[$parent] = [System.Collections.ArrayList]@() }
  [void]$below[$parent].Add($p)
}
$queue = [System.Collections.Queue]::new()
$seen = @{}
$start = $byId[[int]$byId[[int]$PID].ParentProcessId]
if ($start) { $queue.Enqueue($start) }
while ($queue.Count -gt 0) {
  $p = $queue.Dequeue()
  $id = [int]$p.ProcessId
  if ($id -eq $PID -or $seen[$id]) { continue }
  $seen[$id] = $true
  $line = ''
  if ($named) { $line = [string]$p.CommandLine -replace '\\s+', ' ' }
  if ($line.Length -gt 400) { $line = $line.Substring(0, 400) }
  'p|{0}|{1}|{2}|{3}|{4}' -f $id, $p.WorkingSetSize, ($p.KernelModeTime + $p.UserModeTime), $p.Name, $line
  foreach ($c in $below[$id]) { if ($c.CreationDate -ge $p.CreationDate) { $queue.Enqueue($c) } }
}
$os = Get-CimInstance -Query 'SELECT TotalVisibleMemorySize, FreePhysicalMemory FROM Win32_OperatingSystem'
'mem|{0}|{1}' -f $os.TotalVisibleMemorySize, $os.FreePhysicalMemory
$files = @(Get-CimInstance -Query 'SELECT AllocatedBaseSize, CurrentUsage FROM Win32_PageFileUsage')
'swap|{0}|{1}' -f [int]($files | Measure-Object AllocatedBaseSize -Sum).Sum, [int]($files | Measure-Object CurrentUsage -Sum).Sum
$cpu = Get-CimInstance -Query 'SELECT PercentProcessorTime FROM Win32_PerfFormattedData_PerfOS_Processor WHERE Name=''_Total'''
'cpu|{0}' -f $cpu.PercentProcessorTime
'threads|{0}' -f [Environment]::ProcessorCount
`

export const parseWindows = (text: string, hasGpu: boolean): Reading => {
  const lines = text.split(/\r?\n/)
  const numbers = (key: string) => (lines.find(line => line.startsWith(`${key}|`)) ?? '').split('|').slice(1).map(Number)
  const [totalKiB = 0, freeKiB = 0] = numbers('mem')
  const [swapMiB = 0, swapUsedMiB = 0] = numbers('swap')
  const processes: ProcessSample[] = lines.flatMap(line => {
    const [, pid, bytes, time, name, command] = /^p\|(\d+)\|(\d+)\|(\d+)\|([^|]*)\|(.*)$/.exec(line) ?? []

    return command === undefined
      ? []
      : [{
          pid: Number(pid),
          name: (name ?? '?').replace(/\.exe$/i, ''),
          ramKiB: Math.round(Number(bytes) / 1024),
          swapKiB: 0,
          isOnGpu: false,
          // Windows counts in ten millionths of a second.
          ownTicks: Math.round(Number(time) / 100_000),
          endedTicks: 0,
          command,
        }]
  })

  return {
    // Which process is on the card is not told, so the session's commands may all be.
    processes: processes.map((one, index) => ({ ...one, isOnGpu: hasGpu && index > 0 })),
    memory: {
      ramMiB: Math.round(totalKiB / 1024),
      ramUsedMiB: Math.round((totalKiB - freeKiB) / 1024),
      swapMiB,
      swapUsedMiB,
    },
    threads: numbers('threads')[0] || 1,
    cpu: numbers('cpu')[0] || 0,
  }
}

export async function readWindows($: EngineInterface, hasGpu: boolean, isDetailed: boolean): Promise<Reading> {
  const script = `$named = ${isDetailed ? '$true' : '$false'}\n${SCRIPT}`
  const { stdout } = await $.process.run(['powershell', '-NoProfile', '-NonInteractive', '-Command', script], {
    timeoutMs: RUN_TIMEOUT_MS,
  })

  return parseWindows(stdout, hasGpu)
}
