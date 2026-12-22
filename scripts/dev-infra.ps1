param(
    [Parameter(Position = 0)]
    [ValidateSet("up", "down", "status", "logs", "psql")]
    [string]$Action = "status",
    [string]$WslDistro = ""
)

$RepoComposePath = (Resolve-Path (Join-Path $PSScriptRoot "..\infra\docker\docker-compose.dev.yml")).Path

function Invoke-DockerCompose {
    param([string[]]$ComposeArgs)
    if ($WslDistro) {
        $wslPath = ($RepoComposePath -replace '\\', '/') -replace '^([A-Za-z]):', { '/mnt/' + $_.Groups[1].Value.ToLower() }
        wsl -d $WslDistro -- docker compose -f $wslPath @ComposeArgs
    } else {
        docker compose -f $RepoComposePath @ComposeArgs
    }
}

switch ($Action) {
    "up" {
        Invoke-DockerCompose @("up", "-d")
    }
    "down" {
        Invoke-DockerCompose @("down")
    }
    "status" {
        Invoke-DockerCompose @("ps")
    }
    "logs" {
        Invoke-DockerCompose @("logs", "-f", "--tail=100")
    }
    "psql" {
        if ($WslDistro) {
            wsl -d $WslDistro -- docker exec -it stockvera-postgres psql -U stockvera_admin -d stockvera_dev
        } else {
            docker exec -it stockvera-postgres psql -U stockvera_admin -d stockvera_dev
        }
    }
}
