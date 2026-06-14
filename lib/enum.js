const WORKER_JOB_STATUS = {
    PENDING: 0,
    RUNNING: 1,
    COMPLETED: 2,
    FAILED: 3,
}
const WORKER_TYPE = {
    RCLONE: "rclone",
    TORRENT: "torrent",
    BASH: "bash",
    RSYNC: "rsync",
}
const FILE_MANAGER_TYPE = {
    NEW_ANIME: "newanime",
    CHECK: "check"
}

const FILE_MANAGER_STATUS = {
    PENDING: 0,
    RUNNING: 1,
    COMPLETED: 2,
    FAILED: 3,
}

const FILE_TASK_TYPE = {
    STORAGE: "storage",
    ARCHIVE: "archive",
    REMOTE: "remote",
    COLLECTION: "collection",
    TORRENT: "torrent",
}

export { 
    WORKER_JOB_STATUS,
    FILE_MANAGER_TYPE,
    FILE_MANAGER_STATUS,
    FILE_TASK_TYPE,
    WORKER_TYPE,
};