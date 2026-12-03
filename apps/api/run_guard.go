package main

import (
	"log"
	"net/http"

	"api/runner"
)

const runInProgressMessage = "Another deploy, plan or destroy is already running for this project. Wait for it to finish, then try again."

// lockProjectRun takes the project's run lock, or answers 409. The caller must
// call release when the run ends, or when it fails to start one.
func lockProjectRun(w http.ResponseWriter, projectID string) (release func(), ok bool) {
	release, ok = runner.TryLockProject(projectID)
	if !ok {
		http.Error(w, runInProgressMessage, http.StatusConflict)
	}
	return release, ok
}

// refusedForLegacyState answers 409 if the run must wait for the legacy state
// migration (see legacyStateBlock).
func refusedForLegacyState(w http.ResponseWriter, projectID, canvasJSON string) bool {
	message, err := legacyStateBlock(projectID, canvasJSON)
	if err != nil {
		log.Printf("[RUNNER] Legacy state check failed for project %s: %v\n", projectID, err)
		http.Error(w, "Could not check for Terraform state awaiting migration. An administrator should check the API logs.", http.StatusInternalServerError)
		return true
	}
	if message != "" {
		http.Error(w, message, http.StatusConflict)
		return true
	}
	return false
}
