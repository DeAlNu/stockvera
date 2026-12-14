param(
    [Parameter(Position = 0)]
    [ValidateSet("up", "down", "status", "logs", "psql")]
    [string]$Action = "status"
)

$ComposeFile = "/mnt/d/Projects/TheG/infra/docker/docker-compose.dev.yml"
$Distro = "Ubuntu-26.04"

switch ($Action) {
    "up" {
        wsl -d $Distro -- docker compose -f $ComposeFile up -d
    }
    "down" {
        wsl -d $Distro -- docker compose -f $ComposeFile down
    }
    "status" {
        wsl -d $Distro -- docker compose -f $ComposeFile ps
    }
    "logs" {
        wsl -d $Distro -- docker compose -f $ComposeFile logs -f --tail=100
    }
    "psql" {
        wsl -d $Distro -- docker exec -it stockvera-postgres psql -U stockvera_admin -d stockvera_dev
    }
}
