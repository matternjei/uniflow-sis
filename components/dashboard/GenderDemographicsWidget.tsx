import React, { useState, useEffect } from 'react';
import { PieChart, Pie, Cell, ResponsiveContainer } from 'recharts';
import { fetchStudents } from '../../services/dataService';
import { Card } from '../ui';

const COLORS = { male: '#7c3aed', female: '#f97316' };

const GenderDemographicsWidget: React.FC = () => {
  const [data, setData] = useState<{ male: number; female: number; total: number }>({ male: 0, female: 0, total: 0 });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      try {
        const students = await fetchStudents();
        const male = students.filter(s => s.sex === 'MALE').length;
        const female = students.filter(s => s.sex === 'FEMALE').length;
        setData({ male, female, total: students.length });
      } catch (e) {
        console.error('Failed to load gender demographics', e);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  const chartData = [
    { name: 'Male', value: data.male },
    { name: 'Female', value: data.female },
  ];

  const malePercent = data.total > 0 ? Math.round((data.male / data.total) * 100) : 0;
  const femalePercent = data.total > 0 ? Math.round((data.female / data.total) * 100) : 0;

  return (
    <Card padding="md">
      <h3 className="text-sm font-bold text-slate-800 dark:text-white mb-4">Students</h3>

      {loading ? (
        <div className="flex items-center justify-center h-48">
          <i className="fa-solid fa-spinner fa-spin text-slate-300 text-xl"></i>
        </div>
      ) : (
        <>
          <div className="relative h-48 min-h-48 min-w-0 w-full overflow-hidden">
            <ResponsiveContainer width="100%" height={192} minWidth={1}>
              <PieChart>
                <Pie
                  data={chartData}
                  cx="50%"
                  cy="50%"
                  innerRadius={55}
                  outerRadius={80}
                  startAngle={90}
                  endAngle={-270}
                  paddingAngle={3}
                  dataKey="value"
                  stroke="none"
                >
                  <Cell fill={COLORS.male} />
                  <Cell fill={COLORS.female} />
                </Pie>
              </PieChart>
            </ResponsiveContainer>
            {/* Center label */}
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <span className="text-[10px] text-slate-400 uppercase tracking-wide font-medium">Total</span>
              <span className="text-2xl font-extrabold text-slate-800 dark:text-white">{data.total.toLocaleString()}</span>
            </div>
          </div>

          {/* Legend */}
          <div className="flex items-center justify-center gap-6 mt-2">
            <div className="flex items-center gap-2">
              <span className="w-3 h-3 rounded-full" style={{ backgroundColor: COLORS.male }} />
              <span className="text-xs text-slate-600 dark:text-slate-400">Male <span className="font-bold">{malePercent}%</span></span>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-3 h-3 rounded-full" style={{ backgroundColor: COLORS.female }} />
              <span className="text-xs text-slate-600 dark:text-slate-400">Female <span className="font-bold">{femalePercent}%</span></span>
            </div>
          </div>
        </>
      )}
    </Card>
  );
};

export default GenderDemographicsWidget;
