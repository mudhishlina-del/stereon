function result = sentinel_simulate(a,runDir)
%SENTINEL_SIMULATE Build, run and compare actual Simulink logs to MATLAB.
modelInfo = sentinel_build_model(a,runDir);
load_system(modelInfo.file);
cleanup = onCleanup(@() close_system(modelInfo.name,0));
out = sim(modelInfo.name);
names = {'sim_filtered_left','sim_filtered_right','sim_envelope_left', ...
    'sim_envelope_right','sim_activity_flag','sim_harmonic_flag', ...
    'sim_direction','sim_direction_valid'};
logs = struct;
for k=1:numel(names)
    ts = out.get(names{k});
    assert(isa(ts,'timeseries'),'ECE270:SimulationLog','Missing timeseries: %s',names{k});
    values = double(ts.Data(:)); time = double(ts.Time(:));
    assert(numel(values)==numel(a.time) && numel(time)==numel(a.time), ...
        'ECE270:SimulationGrid','Unexpected output sample count for %s.',names{k});
    assert(max(abs(time-a.time))<1e-9,'ECE270:SimulationGrid', ...
        'Output timestamps differ from audio sampling grid.');
    logs.(names{k}) = struct('Time',time,'Data',values);
end
checks = struct;
checks.filter_max_abs_error = max(abs([logs.sim_filtered_left.Data, ...
    logs.sim_filtered_right.Data]-a.filtered),[],'all');
checks.envelope_max_abs_error = max(abs([logs.sim_envelope_left.Data, ...
    logs.sim_envelope_right.Data]-a.envelope),[],'all');
checks.activity_equal = isequal(logs.sim_activity_flag.Data>0,a.reference.activity);
checks.candidate_equal = isequal(logs.sim_harmonic_flag.Data>0,a.reference.candidate);
checks.direction_equal = max(abs(logs.sim_direction.Data-a.reference.direction))<1e-10;
checks.validity_equal = isequal(logs.sim_direction_valid.Data>0,a.reference.direction_valid);
scale = max(1,max(abs(a.filtered(:))));
checks.passed = checks.filter_max_abs_error<1e-7*scale && ...
    checks.envelope_max_abs_error<1e-7*scale && checks.activity_equal && ...
    checks.candidate_equal && checks.direction_equal && checks.validity_equal;
assert(checks.passed,'ECE270:SimulationMismatch', ...
    'Simulink/reference mismatch. Filter error %.3g; envelope error %.3g.', ...
    checks.filter_max_abs_error,checks.envelope_max_abs_error);
result = struct('status','PASSED','message','Actual Simulink logs match MATLAB reference.', ...
    'model',modelInfo,'logs',logs,'checks',checks,'outputSource','SIMULINK');
end
