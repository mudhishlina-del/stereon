function WATCH_SYNCED_ECE270(driveFolder)
% Analyze each newly observed latest clip. Ctrl+C stops the watcher.
lastFile = '';
lastWarning = '';
fprintf('Watching synced clips. Press Ctrl+C to stop.\n');
while true
    files = dir(fullfile(driveFolder, 'DroneRecorder', '*.WAV'));
    names = {files.name};
    names = sort(names(~cellfun(@isempty, regexp(names, '^\d{9}\.WAV$', 'once'))));
    if ~isempty(names) && ~strcmp(lastFile, names{end})
        try
            session = RUN_SYNCED_ECE270(driveFolder, 'RunSimulink', true, ...
                'ShowDashboard', false, 'ExportFigures', false);
            [~, name, ext] = fileparts(session.analysis.source.file);
            lastFile = [name ext];
            lastWarning = '';
        catch exception
            message = sprintf('%s: %s', names{end}, exception.message);
            if ~strcmp(message, lastWarning)
                warning('ECE270:WatchRetry', 'Will retry recording sync. %s', message);
                lastWarning = message;
            end
        end
    end
    pause(5);
end
end
