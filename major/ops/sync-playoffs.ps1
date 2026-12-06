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
if ($knownPairs.Count -eq 8) { return }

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

if ($added -eq 0) { return }

$fullPath = (Resolve-Path -LiteralPath $CatalogPath).ProviderPath
$temporary = Join-Path (Split-Path -LiteralPath $fullPath) ([System.IO.Path]::GetRandomFileName())
try {
    $json = ConvertTo-Json -InputObject $catalog -Depth 5
    [System.IO.File]::WriteAllText($temporary, $json, [System.Text.UTF8Encoding]::new($false))
    [System.IO.File]::Replace($temporary, $fullPath, [NullString]::Value)
} finally {
    if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary }
}
Write-Output "Added $added Major playoff replays."
