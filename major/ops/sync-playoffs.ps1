param(
    [Parameter(Mandatory)]
    [string] $CatalogPath
)

$ErrorActionPreference = 'Stop'
$catalog = Get-Content -LiteralPath $CatalogPath -Raw | ConvertFrom-Json
$rounds = 'quarterfinals', 'semifinals', 'finals'

function Get-PairKey([string] $First, [string] $Second) {
    (@($First, $Second) | Sort-Object) -join '|'
}

$knownPairs = @{}
foreach ($round in $rounds) {
    foreach ($match in $catalog.$round) {
        if ($match[2]) {
            $knownPairs[(Get-PairKey $match[0] $match[1])] = $true
        }
    }
}
$linkedBroadcasts = 0
foreach ($round in $rounds) {
    foreach ($match in $catalog.$round) {
        if ($match.Count -gt 3 -and $match[3]) { $linkedBroadcasts++ }
    }
}
if ($knownPairs.Count -eq 8 -and $linkedBroadcasts -eq 8) { return }

$teams = @{}
$quarterfinalSlots = @{}
for ($index = 0; $index -lt $catalog.quarterfinals.Count; $index++) {
    $match = $catalog.quarterfinals[$index]
    foreach ($team in $match[0], $match[1]) {
        $teams[$team] = $team
        $quarterfinalSlots[$team] = $index
    }
}
$teams['G2 Esports'] = 'G2'
$teams['NiP'] = 'Ninjas in Pyjamas'
$teams['FUT Esports'] = 'FUT'
$teams['Natus Vincere'] = 'NAVI'
$teams['Team Vitality'] = 'Vitality'
$teams['1win'] = 'The One'
$teams['FURIA Esports'] = 'FURIA'
$teams['Team Spirit'] = 'Spirit'

$url = 'https://www.youtube.com/feeds/videos.xml?channel_id=UC5nM2vKeikf6_gk45gyM87g'
$response = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 20
$feed = [System.Xml.XmlDocument]::new()
$feed.XmlResolver = $null
$feed.LoadXml($response.Content)
$namespace = [System.Xml.XmlNamespaceManager]::new($feed.NameTable)
$namespace.AddNamespace('atom', 'http://www.w3.org/2005/Atom')
$namespace.AddNamespace('yt', 'http://www.youtube.com/xml/schemas/2015')
$entries = @($feed.SelectNodes('/atom:feed/atom:entry', $namespace))
[array]::Reverse($entries)

$playoffStart = [DateTimeOffset]::Parse('2026-12-10T00:00:00+08:00')
$titlePattern = '\A(?<home>.+?)\s+vs\.?\s+(?<away>.+?)\s+[-\u2013\u2014]\s+PGL (?:CS2 )?Major Singapore 2026(?:\s+[-\u2013\u2014]\s+(?<suffix>.+))?\z'
$added = 0
foreach ($entry in $entries) {
    $fields = $entry.CreateNavigator()
    $video = $fields.Evaluate('string(yt:videoId)', $namespace)
    if ($video -cnotmatch '\A[A-Za-z0-9_-]{11}\z') { continue }
    $published = [DateTimeOffset]::MinValue
    $date = $fields.Evaluate('string(atom:published)', $namespace)
    if (-not [DateTimeOffset]::TryParse($date, [ref] $published) -or $published -lt $playoffStart) { continue }

    $title = $fields.Evaluate('string(atom:title)', $namespace).Trim()
    if ($title -notmatch $titlePattern) { continue }
    $homeTeam = $teams[$Matches.home.Trim()]
    $awayTeam = $teams[$Matches.away.Trim()]
    $suffix = $Matches.suffix
    if (-not $homeTeam -or -not $awayTeam -or $homeTeam -eq $awayTeam) { continue }
    if ($suffix -match '\bstage\s+[123]\b|\bhighlights?\b|\bmap\s+\d+\b|\binterview\b') { continue }

    $pair = Get-PairKey $homeTeam $awayTeam
    if ($knownPairs.ContainsKey($pair)) { continue }

    # Each semifinal pairs neighboring quarterfinal slots. The final and third-place game cross the two halves.
    $homeSlot = $quarterfinalSlots[$homeTeam]
    $awaySlot = $quarterfinalSlots[$awayTeam]
    if ($homeSlot -eq $awaySlot) {
        $catalog.quarterfinals[$homeSlot][2] = $video
    } elseif ([math]::Floor($homeSlot / 2) -eq [math]::Floor($awaySlot / 2)) {
        if ($catalog.semifinals.Count -ge 2) { continue }
        $catalog.semifinals += , @($homeTeam, $awayTeam, $video)
    } else {
        if ($catalog.finals.Count -ge 2) { continue }
        $catalog.finals += , @($homeTeam, $awayTeam, $video)
    }
    $knownPairs[$pair] = $true
    $added++
}

function Get-Broadcast([string] $Video) {
    $page = Invoke-WebRequest -Uri "https://www.youtube.com/watch?v=$Video" -UseBasicParsing -TimeoutSec 12
    $payload = [regex]::Match($page.Content, '(?s)\bytInitialPlayerResponse\s*=\s*(\{.*?\});\s*</script>')
    if (-not $payload.Success) { return }
    $metadata = $payload.Groups[1].Value | ConvertFrom-Json
    $details = $metadata.videoDetails
    $live = $metadata.microformat.playerMicroformatRenderer.liveBroadcastDetails

    if ($details.channelId -ne 'UC5jpxDZx4yoBo324pMQ91Ww' -or
        $details.title -notmatch '\bPGL (?:CS2 )?Major Singapore 2026\b' -or
        $metadata.playabilityStatus.status -ne 'OK' -or
        $live.isLiveNow -ne $false -or -not $live.startTimestamp -or -not $live.endTimestamp) { return }

    $first = [DateTimeOffset] $live.startTimestamp
    $last = [DateTimeOffset] $live.endTimestamp
    $length = [int] $details.lengthSeconds
    if ($length -lt 3600 -or ($last - $first).TotalSeconds -gt $length + 240) { return }

    [pscustomobject]@{ Video = $Video; Start = $first; Length = $length }
}

function Add-PlayoffBroadcasts {
    $url = 'https://spectateesports.live/api/tournaments?mode=cs-feed'
    $recent = Invoke-RestMethod -Uri $url -TimeoutSec 12
    $archives = @{}
    $count = 0
    if (-not $catalog.broadcasts) {
        $catalog | Add-Member -NotePropertyName broadcasts -NotePropertyValue ([pscustomobject]@{})
    }

    foreach ($game in $recent.games) {
        if ($game.serieId -ne 11176 -or $game.position -ne 1 -or -not $game.startTime) { continue }
        $played = [DateTimeOffset]::FromUnixTimeSeconds([long] $game.startTime)
        $day = ($played.ToOffset($playoffStart.Offset).Date - $playoffStart.Date).Days + 1
        if ($day -lt 1 -or $day -gt 4) { continue }

        $gameHome = $teams[[string] $game.radiantTeam]
        $gameAway = $teams[[string] $game.direTeam]
        if (-not $gameHome -or -not $gameAway) { continue }
        $pair = Get-PairKey $gameHome $gameAway

        foreach ($round in $rounds) {
            $rows = $catalog.$round
            for ($index = 0; $index -lt $rows.Count; $index++) {
                $match = $rows[$index]
                if (-not $match[2] -or $match.Count -gt 3 -or (Get-PairKey $match[0] $match[1]) -ne $pair) { continue }

                foreach ($entry in $game.allStreams) {
                    if ($entry.source -ne 'youtube' -or $entry.language -ne 'en' -or
                        $entry.raw_url -cnotmatch '\Ahttps://(?:www\.)?youtube\.com/watch\?v=(?<id>[A-Za-z0-9_-]{11})(?:&.*)?\z') { continue }
                    $video = $Matches.id
                    if (-not $archives.ContainsKey($video)) {
                        try {
                            $archives[$video] = Get-Broadcast $video
                        } catch {
                            $archives[$video] = $null
                        }
                    }

                    $archive = $archives[$video]
                    if (-not $archive) { continue }
                    $offset = [int] [math]::Floor(($played - $archive.Start).TotalSeconds)
                    if ($offset -lt 0 -or $offset -ge ($archive.Length - 900)) { continue }

                    $rows[$index] = @($match[0], $match[1], $match[2], @($video, [math]::Max(0, $offset - 60)))
                    $streams = @($catalog.broadcasts.$round | Where-Object { $_ -and $_.video -ne $video })
                    $streams += [pscustomobject]@{ video = $video; day = $day }
                    $catalog.broadcasts | Add-Member -NotePropertyName $round -NotePropertyValue @($streams | Sort-Object day) -Force
                    $count++
                    break
                }
            }
        }
    }
    return $count
}

$addedBroadcasts = 0
try {
    $addedBroadcasts = Add-PlayoffBroadcasts
} catch {
    Write-Warning 'Playoff broadcast metadata is temporarily unavailable.'
}
if ($added -eq 0 -and $addedBroadcasts -eq 0) { return }

$fullPath = (Resolve-Path -LiteralPath $CatalogPath).ProviderPath
$temporary = Join-Path (Split-Path -LiteralPath $fullPath) ([System.IO.Path]::GetRandomFileName())
try {
    $json = ConvertTo-Json -InputObject $catalog -Depth 5
    [System.IO.File]::WriteAllText($temporary, $json, [System.Text.UTF8Encoding]::new($false))
    [System.IO.File]::Replace($temporary, $fullPath, [NullString]::Value)
} finally {
    if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary }
}
Write-Output "Added $added Major playoff replays and $addedBroadcasts broadcast start points."
